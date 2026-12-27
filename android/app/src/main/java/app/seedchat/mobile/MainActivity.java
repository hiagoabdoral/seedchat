package app.seedchat.mobile;

import android.content.Intent;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(SeedChatNativePlugin.class);
        super.onCreate(savedInstanceState);
        handleNotificationIntent(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleNotificationIntent(intent);
    }

    @Override
    public void onResume() {
        super.onResume();
        SeedChatState.setAppForeground(true);
    }

    @Override
    public void onPause() {
        SeedChatState.setAppForeground(false);
        super.onPause();
    }

    private void handleNotificationIntent(Intent intent) {
        if (intent == null) return;
        String roomTag = intent.getStringExtra(SeedChatNotificationHelper.EXTRA_ROOM_TAG);
        if (roomTag != null && !roomTag.isEmpty()) {
            SeedChatNativePlugin.notifyRoomTapped(roomTag);
            intent.removeExtra(SeedChatNotificationHelper.EXTRA_ROOM_TAG);
        }
    }
}
