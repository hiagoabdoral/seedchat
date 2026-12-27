package app.seedchat.mobile;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

public class SeedChatBootReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null || !Intent.ACTION_BOOT_COMPLETED.equals(intent.getAction())) {
            return;
        }
        try {
            if (!SeedChatState.loadWatchedRooms(context).isEmpty()) {
                SeedChatBackgroundService.startOrRefresh(context);
            }
        } catch (Exception ignored) {
            // Ignora restrição de inicialização em background
        }
    }
}
