package app.seedchat.mobile;

import android.content.Context;
import android.content.SharedPreferences;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Estado em memória e preferências públicas (apenas roomTag, roomName e URLs de relays)
 * para o serviço de notificações em segundo plano. Nenhuma frase ou chave é armazenada aqui.
 */
final class SeedChatState {
    private static final String PREFS_NAME = "seedchat_bg_watch";
    private static final String KEY_ROOMS = "rooms";
    private static final String KEY_RELAYS = "relays";
    private static final int MAX_SEEN_EVENTS = 2000;

    private static volatile boolean appForeground = false;
    private static volatile String activeRoomTag = null;
    private static volatile String pendingRoomTag = null;

    private static final Set<String> ownPubkeys = Collections.synchronizedSet(new HashSet<>());
    private static final LinkedHashSet<String> seenEventIds = new LinkedHashSet<>();

    private SeedChatState() {}

    static final class WatchedRoom {
        final String roomTag;
        final String roomName;

        WatchedRoom(String roomTag, String roomName) {
            this.roomTag = roomTag;
            this.roomName = roomName;
        }
    }

    static boolean isAppForeground() {
        return appForeground;
    }

    static void setAppForeground(boolean foreground) {
        appForeground = foreground;
    }

    static String getActiveRoomTag() {
        return activeRoomTag;
    }

    static void setActiveRoomTag(String roomTag) {
        activeRoomTag = roomTag;
    }

    static void setPendingRoomTag(String roomTag) {
        pendingRoomTag = roomTag;
    }

    static String consumePendingRoomTag() {
        String tag = pendingRoomTag;
        pendingRoomTag = null;
        return tag;
    }

    static void updateOwnPubkeys(List<String> pubkeys) {
        synchronized (ownPubkeys) {
            ownPubkeys.clear();
            for (String key : pubkeys) {
                if (key != null && !key.isEmpty()) {
                    ownPubkeys.add(key);
                }
            }
        }
    }

    static boolean isOwnPubkey(String pubkey) {
        return pubkey != null && ownPubkeys.contains(pubkey);
    }

    static void addKnownEventIds(List<String> ids) {
        synchronized (seenEventIds) {
            for (String id : ids) {
                markEventSeenLocked(id);
            }
        }
    }

    static boolean markEventSeenIfNew(String eventId) {
        if (eventId == null || eventId.isEmpty()) {
            return false;
        }
        synchronized (seenEventIds) {
            if (seenEventIds.contains(eventId)) {
                return false;
            }
            markEventSeenLocked(eventId);
            return true;
        }
    }

    private static void markEventSeenLocked(String eventId) {
        if (eventId == null || eventId.isEmpty()) {
            return;
        }
        seenEventIds.add(eventId);
        while (seenEventIds.size() > MAX_SEEN_EVENTS) {
            String oldest = seenEventIds.iterator().next();
            seenEventIds.remove(oldest);
        }
    }

    static void saveWatchConfig(Context context, List<WatchedRoom> rooms, List<String> relays) {
        try {
            JSONArray roomsArr = new JSONArray();
            for (WatchedRoom room : rooms) {
                JSONObject obj = new JSONObject();
                obj.put("roomTag", room.roomTag);
                obj.put("roomName", room.roomName);
                roomsArr.put(obj);
            }

            JSONArray relaysArr = new JSONArray();
            for (String relay : relays) {
                if (relay != null && !relay.trim().isEmpty()) {
                    relaysArr.put(relay.trim());
                }
            }

            SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            prefs.edit()
                .putString(KEY_ROOMS, roomsArr.toString())
                .putString(KEY_RELAYS, relaysArr.toString())
                .apply();
        } catch (Exception ignored) {
            // Ignora falha transitória de persistência
        }
    }

    static List<WatchedRoom> loadWatchedRooms(Context context) {
        List<WatchedRoom> result = new ArrayList<>();
        try {
            SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            String raw = prefs.getString(KEY_ROOMS, "[]");
            JSONArray arr = new JSONArray(raw);
            for (int i = 0; i < arr.length(); i++) {
                JSONObject obj = arr.optJSONObject(i);
                if (obj == null) continue;
                String tag = obj.optString("roomTag", "");
                String name = obj.optString("roomName", "SeedChat");
                if (!tag.isEmpty()) {
                    result.add(new WatchedRoom(tag, name.isEmpty() ? "SeedChat" : name));
                }
            }
        } catch (Exception ignored) {
            return new ArrayList<>();
        }
        return result;
    }

    static Map<String, String> loadRoomNameMap(Context context) {
        Map<String, String> map = new HashMap<>();
        for (WatchedRoom room : loadWatchedRooms(context)) {
            map.put(room.roomTag, room.roomName);
        }
        return map;
    }

    static List<String> loadWatchedRelays(Context context) {
        List<String> result = new ArrayList<>();
        try {
            SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            String raw = prefs.getString(KEY_RELAYS, "[]");
            JSONArray arr = new JSONArray(raw);
            for (int i = 0; i < arr.length(); i++) {
                String url = arr.optString(i, "").trim();
                if (url.startsWith("wss://") || url.startsWith("ws://")) {
                    result.add(url);
                }
            }
        } catch (Exception ignored) {
            // Usa lista padrão abaixo
        }
        if (result.isEmpty()) {
            result.add("wss://relay.damus.io/");
            result.add("wss://nos.lol/");
            result.add("wss://relay.primal.net/");
            result.add("wss://offchain.pub/");
        }
        return result;
    }
}
