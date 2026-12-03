package com.helper.app;

import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;

import java.lang.reflect.Constructor;
import java.lang.reflect.Method;

/**
 * 轻量后台生成保活前台服务 + 回复完成系统通知（兼容 android-23 编译与 Android 8+~15 运行时）。
 * 仅在模型生成期间运行并持有 PARTIAL_WAKE_LOCK，所有任务结束后立即自动停止并释放锁。
 */
public final class GenerationService extends Service {
    private static final String CH_GEN_ID = "helper_bg_generation";
    private static final String CH_DONE_ID = "helper_reply_done";
    private static final int FG_NOTIF_ID = 41001;
    private static final int DONE_NOTIF_BASE = 42000;
    private static final String EXTRA_COUNT = "active_count";
    private static int doneSeq = 0;

    private PowerManager.WakeLock wakeLock;

    public static void startRunning(Context ctx, int activeCount) {
        if (ctx == null) return;
        try {
            Context app = ctx.getApplicationContext();
            Intent it = new Intent(app, GenerationService.class);
            it.putExtra(EXTRA_COUNT, Math.max(1, activeCount));
            if (Build.VERSION.SDK_INT >= 26) {
                try {
                    Method m = Context.class.getMethod("startForegroundService", Intent.class);
                    m.invoke(app, it);
                    return;
                } catch (Throwable ignored) {}
            }
            app.startService(it);
        } catch (Throwable ignored) {}
    }

    public static void stopRunning(Context ctx) {
        if (ctx == null) return;
        try {
            Context app = ctx.getApplicationContext();
            app.stopService(new Intent(app, GenerationService.class));
        } catch (Throwable ignored) {}
    }

    public static void notifyReplyDone(Context ctx, String agentName, String preview, boolean failed) {
        if (ctx == null) return;
        try {
            Context app = ctx.getApplicationContext();
            NotificationManager nm = (NotificationManager) app.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            ensureChannel(nm, CH_DONE_ID, "回复完成通知", 4); // IMPORTANCE_HIGH = 4

            String name = (agentName != null && agentName.trim().length() > 0) ? agentName.trim() : "小助手";
            String title = failed ? (name + " 生成遇到问题") : (name + " 已完成回复");
            String body = (preview != null && preview.trim().length() > 0)
                    ? preview.trim().replace('\n', ' ')
                    : (failed ? "点击查看详情" : "回复已生成完毕，点击查看");
            if (body.length() > 80) body = body.substring(0, 80) + "…";

            Notification.Builder b = new Notification.Builder(app)
                    .setSmallIcon(resolveSmallIcon(app))
                    .setContentTitle(title)
                    .setContentText(body)
                    .setAutoCancel(true)
                    .setContentIntent(buildMainPendingIntent(app));
            applyChannel(b, CH_DONE_ID);
            if (Build.VERSION.SDK_INT < 26) {
                b.setDefaults(Notification.DEFAULT_ALL);
                b.setPriority(Notification.PRIORITY_HIGH);
            }
            int nid = DONE_NOTIF_BASE + ((++doneSeq) % 20);
            nm.notify(nid, b.build());
        } catch (Throwable ignored) {}
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        int count = intent == null ? 1 : Math.max(1, intent.getIntExtra(EXTRA_COUNT, 1));
        acquireWakeLock();
        try {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) ensureChannel(nm, CH_GEN_ID, "后台生成保活", 2); // IMPORTANCE_LOW = 2
            String text = count > 1
                    ? ("正在后台并行生成 " + count + " 条回复，切后台或切换角色卡不会中断")
                    : "正在后台生成回复，切后台或切换角色卡不会中断";
            Notification.Builder b = new Notification.Builder(this)
                    .setSmallIcon(resolveSmallIcon(this))
                    .setContentTitle("小助手正在思考与输出")
                    .setContentText(text)
                    .setOngoing(true)
                    .setContentIntent(buildMainPendingIntent(this));
            applyChannel(b, CH_GEN_ID);
            if (Build.VERSION.SDK_INT < 26) {
                b.setPriority(Notification.PRIORITY_LOW);
            }
            startForeground(FG_NOTIF_ID, b.build());
        } catch (Throwable ignored) {}
        return START_NOT_STICKY;
    }

    @Override
    public void onDestroy() {
        try { stopForeground(true); } catch (Throwable ignored) {}
        releaseWakeLock();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    private void acquireWakeLock() {
        try {
            if (wakeLock == null) {
                PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
                if (pm != null) {
                    wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "com.helper.app:bg_gen");
                    wakeLock.setReferenceCounted(false);
                }
            }
            if (wakeLock != null && !wakeLock.isHeld()) {
                wakeLock.acquire(15L * 60L * 1000L);
            }
        } catch (Throwable ignored) {}
    }

    private void releaseWakeLock() {
        try {
            if (wakeLock != null && wakeLock.isHeld()) {
                wakeLock.release();
            }
        } catch (Throwable ignored) {}
    }

    private static int resolveSmallIcon(Context ctx) {
        try {
            if (ctx != null && ctx.getApplicationInfo() != null && ctx.getApplicationInfo().icon != 0) {
                return ctx.getApplicationInfo().icon;
            }
        } catch (Throwable ignored) {}
        return android.R.drawable.ic_dialog_info;
    }

    private static PendingIntent buildMainPendingIntent(Context ctx) {
        Intent open = new Intent(ctx, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_NEW_TASK);
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? 0x04000000 : 0);
        return PendingIntent.getActivity(ctx, 1001, open, piFlags);
    }

    private static void ensureChannel(NotificationManager nm, String id, String name, int importance) {
        if (Build.VERSION.SDK_INT < 26 || nm == null) return;
        try {
            Class<?> chCls = Class.forName("android.app.NotificationChannel");
            Constructor<?> ctor = chCls.getConstructor(String.class, CharSequence.class, int.class);
            Object ch = ctor.newInstance(id, name, Integer.valueOf(importance));
            if (CH_GEN_ID.equals(id)) {
                try {
                    Method setShowBadge = chCls.getMethod("setShowBadge", boolean.class);
                    setShowBadge.invoke(ch, Boolean.FALSE);
                } catch (Throwable ignored) {}
            }
            Method create = NotificationManager.class.getMethod("createNotificationChannel", chCls);
            create.invoke(nm, ch);
        } catch (Throwable ignored) {}
    }

    private static void applyChannel(Notification.Builder b, String channelId) {
        if (Build.VERSION.SDK_INT < 26 || b == null) return;
        try {
            Method setCh = Notification.Builder.class.getMethod("setChannelId", String.class);
            setCh.invoke(b, channelId);
        } catch (Throwable ignored) {}
    }
}
