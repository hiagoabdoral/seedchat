package app.seedchat.mobile;

import android.Manifest;
import android.os.Build;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONObject;

@CapacitorPlugin(
    name = "SeedChatNative",
    permissions = {
        @Permission(
            alias = "notifications",
            strings = { Manifest.permission.POST_NOTIFICATIONS }
        )
    }
)
public class SeedChatNativePlugin extends Plugin {
    private static SeedChatNativePlugin activeInstance;

    @Override
    public void load() {
        super.load();
        activeInstance = this;
        SeedChatNotificationHelper.ensureChannels(getContext());
    }

    static void notifyRoomTapped(String roomTag) {
        if (roomTag == null || roomTag.isEmpty()) return;
        SeedChatState.setPendingRoomTag(roomTag);
        if (activeInstance != null) {
            JSObject data = new JSObject();
            data.put("roomTag", roomTag);
            activeInstance.notifyListeners("notificationTapped", data, true);
        }
    }

    private String resolvePermissionStatus() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            return "granted";
        }
        PermissionState state = getPermissionState("notifications");
        if (state == PermissionState.GRANTED) {
            return "granted";
        }
        if (state == PermissionState.DENIED) {
            return "denied";
        }
        return "default";
    }

    @PluginMethod
    public void checkNotificationPermission(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("status", resolvePermissionStatus());
        call.resolve(ret);
    }

    @PluginMethod
    public void requestNotificationPermission(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            JSObject ret = new JSObject();
            ret.put("status", "granted");
            call.resolve(ret);
            return;
        }
        if (getPermissionState("notifications") == PermissionState.GRANTED) {
            JSObject ret = new JSObject();
            ret.put("status", "granted");
            call.resolve(ret);
            return;
        }
        requestPermissionForAlias("notifications", call, "notificationsCallback");
    }

    @PermissionCallback
    private void notificationsCallback(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("status", resolvePermissionStatus());
        call.resolve(ret);
    }

    @PluginMethod
    public void syncWatchedRooms(PluginCall call) {
        List<SeedChatState.WatchedRoom> rooms = new ArrayList<>();
        JSArray roomsArr = call.getArray("rooms", new JSArray());
        for (int i = 0; i < roomsArr.length(); i++) {
            JSONObject obj = roomsArr.optJSONObject(i);
            if (obj == null) continue;
            String tag = obj.optString("roomTag", "");
            String name = obj.optString("roomName", "SeedChat");
            if (!tag.isEmpty()) {
                rooms.add(new SeedChatState.WatchedRoom(tag, name));
            }
        }

        List<String> relays = new ArrayList<>();
        JSArray relaysArr = call.getArray("relays", new JSArray());
        for (int i = 0; i < relaysArr.length(); i++) {
            String url = relaysArr.optString(i, "");
            if (!url.isEmpty()) {
                relays.add(url);
            }
        }

        List<String> ownPubkeys = new ArrayList<>();
        JSArray pubkeysArr = call.getArray("ownPubkeys", new JSArray());
        for (int i = 0; i < pubkeysArr.length(); i++) {
            String key = pubkeysArr.optString(i, "");
            if (!key.isEmpty()) {
                ownPubkeys.add(key);
            }
        }

        List<String> knownIds = new ArrayList<>();
        JSArray idsArr = call.getArray("knownEventIds", new JSArray());
        for (int i = 0; i < idsArr.length(); i++) {
            String id = idsArr.optString(i, "");
            if (!id.isEmpty()) {
                knownIds.add(id);
            }
        }

        String activeRoomTag = call.getString("activeRoomTag", null);
        SeedChatState.setActiveRoomTag(activeRoomTag);
        SeedChatState.updateOwnPubkeys(ownPubkeys);
        SeedChatState.addKnownEventIds(knownIds);
        SeedChatState.saveWatchConfig(getContext(), rooms, relays);

        SeedChatBackgroundService.startOrRefresh(getContext());
        call.resolve();
    }

    @PluginMethod
    public void showMessageNotification(PluginCall call) {
        String roomTag = call.getString("roomTag", "");
        String title = call.getString("title", "SeedChat");
        String body = call.getString("body", "Nova mensagem recebida");
        if (!roomTag.isEmpty()) {
            SeedChatNotificationHelper.showMessageNotification(getContext(), roomTag, title, body);
        }
        call.resolve();
    }

    @PluginMethod
    public void consumePendingRoomTag(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("roomTag", SeedChatState.consumePendingRoomTag());
        call.resolve(ret);
    }
}
