package app.seedchat.mobile;

import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import androidx.core.app.ServiceCompat;
import androidx.core.content.ContextCompat;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.TimeUnit;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.WebSocket;
import okhttp3.WebSocketListener;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Foreground Service que mantém conexões WebSocket leves com relays Nostr públicos
 * para alertar sobre novas mensagens criptografadas mesmo quando o app está em segundo plano.
 */
public class SeedChatBackgroundService extends Service {
    static final String ACTION_REFRESH = "app.seedchat.mobile.ACTION_REFRESH";
    private static final String SUB_ID = "sc-bg";

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final Map<String, WebSocket> sockets = new HashMap<>();
    private final Map<String, Integer> backoffByRelay = new HashMap<>();
    private OkHttpClient httpClient;
    private volatile boolean destroyed = false;

    static void startOrRefresh(Context context) {
        List<SeedChatState.WatchedRoom> rooms = SeedChatState.loadWatchedRooms(context);
        Intent intent = new Intent(context, SeedChatBackgroundService.class);
        if (rooms.isEmpty()) {
            context.stopService(intent);
            return;
        }
        intent.setAction(ACTION_REFRESH);
        try {
            ContextCompat.startForegroundService(context, intent);
        } catch (Exception ignored) {
            // Sistema pode restringir início em background em alguns cenários OEM
        }
    }

    @Override
    public void onCreate() {
        super.onCreate();
        httpClient = new OkHttpClient.Builder()
            .pingInterval(25, TimeUnit.SECONDS)
            .readTimeout(0, TimeUnit.MILLISECONDS)
            .build();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        List<SeedChatState.WatchedRoom> rooms = SeedChatState.loadWatchedRooms(this);
        if (rooms.isEmpty()) {
            stopForegroundCompat();
            stopSelf();
            return START_NOT_STICKY;
        }

        int serviceType = Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE
            ? ServiceInfo.FOREGROUND_SERVICE_TYPE_REMOTE_MESSAGING
            : 0;
        ServiceCompat.startForeground(
            this,
            SeedChatNotificationHelper.SERVICE_NOTIFICATION_ID,
            SeedChatNotificationHelper.buildForegroundNotification(this, rooms.size()),
            serviceType
        );

        reconnectRelays(rooms, SeedChatState.loadWatchedRelays(this));
        return START_STICKY;
    }

    private void stopForegroundCompat() {
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE);
    }

    private synchronized void closeAllSockets() {
        for (WebSocket ws : sockets.values()) {
            try {
                ws.close(1000, "refresh");
            } catch (Exception ignored) {
                ws.cancel();
            }
        }
        sockets.clear();
    }

    private synchronized void reconnectRelays(
        List<SeedChatState.WatchedRoom> rooms,
        List<String> relays
    ) {
        mainHandler.removeCallbacksAndMessages(null);
        closeAllSockets();
        backoffByRelay.clear();

        for (String url : relays) {
            openRelaySocket(url, rooms);
        }
    }

    private void openRelaySocket(String url, List<SeedChatState.WatchedRoom> rooms) {
        if (destroyed) return;
        Request request;
        try {
            request = new Request.Builder().url(url).build();
        } catch (Exception ignored) {
            return;
        }

        WebSocket ws = httpClient.newWebSocket(request, new WebSocketListener() {
            @Override
            public void onOpen(WebSocket webSocket, Response response) {
                backoffByRelay.put(url, 0);
                sendSubscription(webSocket, rooms);
            }

            @Override
            public void onMessage(WebSocket webSocket, String text) {
                handleRelayMessage(text);
            }

            @Override
            public void onClosed(WebSocket webSocket, int code, String reason) {
                scheduleReconnect(url);
            }

            @Override
            public void onFailure(WebSocket webSocket, Throwable t, Response response) {
                scheduleReconnect(url);
            }
        });

        synchronized (this) {
            if (destroyed) {
                ws.cancel();
                return;
            }
            sockets.put(url, ws);
        }
    }

    private void sendSubscription(WebSocket ws, List<SeedChatState.WatchedRoom> rooms) {
        try {
            JSONArray tags = new JSONArray();
            for (SeedChatState.WatchedRoom room : rooms) {
                tags.put(room.roomTag);
            }

            JSONObject filter = new JSONObject();
            filter.put("kinds", new JSONArray().put(1));
            filter.put("#t", tags);
            filter.put("since", Math.max(0L, (System.currentTimeMillis() / 1000L) - 30L));

            JSONArray req = new JSONArray();
            req.put("REQ");
            req.put(SUB_ID);
            req.put(filter);
            ws.send(req.toString());
        } catch (Exception ignored) {
            // Falha ao montar filtro
        }
    }

    private void handleRelayMessage(String raw) {
        try {
            JSONArray msg = new JSONArray(raw);
            if (msg.length() < 3 || !"EVENT".equals(msg.optString(0))) {
                return;
            }
            JSONObject event = msg.optJSONObject(2);
            if (event == null || event.optInt("kind", -1) != 1) {
                return;
            }

            String eventId = event.optString("id", "");
            String pubkey = event.optString("pubkey", "");
            if (SeedChatState.isOwnPubkey(pubkey)) {
                SeedChatState.markEventSeenIfNew(eventId);
                return;
            }
            if (!SeedChatState.markEventSeenIfNew(eventId)) {
                return;
            }

            Map<String, String> roomNames = SeedChatState.loadRoomNameMap(this);
            String matchedRoomTag = findMatchingRoomTag(event.optJSONArray("tags"), roomNames);
            if (matchedRoomTag == null) {
                return;
            }

            boolean isViewingThisRoom =
                SeedChatState.isAppForeground()
                    && matchedRoomTag.equals(SeedChatState.getActiveRoomTag());
            if (isViewingThisRoom) {
                return;
            }

            String roomName = roomNames.get(matchedRoomTag);
            SeedChatNotificationHelper.showMessageNotification(
                this,
                matchedRoomTag,
                roomName,
                "Nova mensagem criptografada recebida"
            );
        } catch (Exception ignored) {
            // Ignora frame inválido
        }
    }

    private String findMatchingRoomTag(JSONArray tags, Map<String, String> roomNames) {
        if (tags == null) return null;
        for (int i = 0; i < tags.length(); i++) {
            JSONArray tag = tags.optJSONArray(i);
            if (tag == null || tag.length() < 2) continue;
            if ("t".equals(tag.optString(0))) {
                String value = tag.optString(1, "");
                if (roomNames.containsKey(value)) {
                    return value;
                }
            }
        }
        return null;
    }

    private void scheduleReconnect(String url) {
        if (destroyed) return;
        int attempt = backoffByRelay.containsKey(url) ? backoffByRelay.get(url) : 0;
        long delayMs = Math.min(30_000L, 5_000L * (1L << Math.min(attempt, 3)));
        backoffByRelay.put(url, attempt + 1);

        mainHandler.postDelayed(() -> {
            if (destroyed) return;
            List<SeedChatState.WatchedRoom> rooms = SeedChatState.loadWatchedRooms(this);
            if (rooms.isEmpty()) return;
            List<String> relays = SeedChatState.loadWatchedRelays(this);
            if (!relays.contains(url)) return;
            openRelaySocket(url, rooms);
        }, delayMs);
    }

    @Override
    public void onDestroy() {
        destroyed = true;
        mainHandler.removeCallbacksAndMessages(null);
        closeAllSockets();
        if (httpClient != null) {
            httpClient.dispatcher().executorService().shutdown();
            httpClient.connectionPool().evictAll();
        }
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
