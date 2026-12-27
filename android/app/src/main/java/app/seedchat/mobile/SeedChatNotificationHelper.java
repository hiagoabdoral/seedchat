package app.seedchat.mobile;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;

final class SeedChatNotificationHelper {
    static final String CHANNEL_SERVICE = "seedchat_service";
    static final String CHANNEL_MESSAGES = "seedchat_messages";
    static final String EXTRA_ROOM_TAG = "seedchat_room_tag";
    static final int SERVICE_NOTIFICATION_ID = 4101;

    private SeedChatNotificationHelper() {}

    static void ensureChannels(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            return;
        }
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager == null) return;

        NotificationChannel serviceChannel = new NotificationChannel(
            CHANNEL_SERVICE,
            "Monitoramento em segundo plano",
            NotificationManager.IMPORTANCE_LOW
        );
        serviceChannel.setDescription("Mantém o SeedChat atento a novas mensagens criptografadas.");
        serviceChannel.setShowBadge(false);
        serviceChannel.setSound(null, null);
        manager.createNotificationChannel(serviceChannel);

        NotificationChannel messagesChannel = new NotificationChannel(
            CHANNEL_MESSAGES,
            "Mensagens",
            NotificationManager.IMPORTANCE_HIGH
        );
        messagesChannel.setDescription("Alertas de novas mensagens recebidas no SeedChat.");
        messagesChannel.enableVibration(true);
        messagesChannel.enableLights(true);
        messagesChannel.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
        Uri soundUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
        AudioAttributes attrs = new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_NOTIFICATION_COMMUNICATION_INSTANT)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build();
        messagesChannel.setSound(soundUri, attrs);
        manager.createNotificationChannel(messagesChannel);
    }

    static Notification buildForegroundNotification(Context context, int roomCount) {
        ensureChannels(context);
        Intent intent = new Intent(context, MainActivity.class);
        intent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent pendingIntent = PendingIntent.getActivity(
            context,
            0,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        String subtitle = roomCount == 1
            ? "Aguardando mensagens em 1 conversa criptografada"
            : "Aguardando mensagens em " + roomCount + " conversas criptografadas";

        return new NotificationCompat.Builder(context, CHANNEL_SERVICE)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle("SeedChat ativo")
            .setContentText(subtitle)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setOngoing(true)
            .setSilent(true)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setContentIntent(pendingIntent)
            .build();
    }

    static void showMessageNotification(
        Context context,
        String roomTag,
        String title,
        String body
    ) {
        ensureChannels(context);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (
                ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS)
                    != PackageManager.PERMISSION_GRANTED
            ) {
                return;
            }
        }

        Intent intent = new Intent(context, MainActivity.class);
        intent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        intent.putExtra(EXTRA_ROOM_TAG, roomTag);

        int notificationId = Math.abs(roomTag.hashCode());
        if (notificationId == SERVICE_NOTIFICATION_ID) {
            notificationId += 1;
        }

        PendingIntent pendingIntent = PendingIntent.getActivity(
            context,
            notificationId,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        Notification notification = new NotificationCompat.Builder(context, CHANNEL_MESSAGES)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle(title == null || title.isEmpty() ? "SeedChat" : title)
            .setContentText(body == null || body.isEmpty() ? "Nova mensagem recebida" : body)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_MESSAGE)
            .setAutoCancel(true)
            .setDefaults(NotificationCompat.DEFAULT_ALL)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setContentIntent(pendingIntent)
            .build();

        try {
            NotificationManagerCompat.from(context).notify(notificationId, notification);
        } catch (SecurityException ignored) {
            // Permissão revogada pelo sistema
        }
    }
}
