package com.helper.app;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.DialogInterface;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.database.Cursor;
import android.net.Uri;
import android.provider.OpenableColumns;
import android.os.Build;
import android.os.Bundle;
import android.view.KeyEvent;
import android.view.ActionMode;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.webkit.JavascriptInterface;
import android.webkit.JsResult;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.InputStream;

/**
 * D 方案宿主：全屏 WebView + App 进程内本地网关。
 *
 * - assets/index.html 由 build.sh 从工作区复制，页面通过同源相对路径访问网关
 * - 网关只绑 127.0.0.1 随机端口，避免与网页版 8000 冲突
 * - 密钥存 App 私有目录，不进入 WebView DOM
 * - WebView 默认不弹 JS 对话框，这里把 confirm() 桥接到系统 AlertDialog
 */
public class MainActivity extends Activity {

    private WebView web;
    public static volatile boolean isAppInForeground = true;
    private LocalGateway gateway;
    private static final int REQ_IMAGE = 1001;
    private static final int REQ_FILE = 1002;
    private static final int REQ_CHOOSER = 1003;
    private static final int REQ_RAW_FILE = 1004;
    private volatile boolean allowTextSelection = false;
    private android.webkit.ValueCallback<Uri[]> fileChooserCallback;
    private String pendingFileCallback = "";   // JS 回调函数名
    private volatile int lastBarColor = 0xFFFFFFFF;   // v1.1.42 #1：缓存当前系统栏色，供对话框压暗/还原

    /** 系统栏配色：v1.1.32 #1 改为跟随顶栏填充色（不再硬编码白/灰）。
     *  fillColor 为空时回落旧逻辑：深色 #1f2329、浅色白。图标明暗按填充色亮度自动反转。 */
    private void applyTheme(final String theme) { applyTheme(theme, null); }
    private void applyTheme(final String theme, final String fillColor) {
        if (Build.VERSION.SDK_INT < 21) return;
        final boolean dark = "dark".equals(theme);
        final Runnable task = new Runnable() {
            public void run() {
                Window w = getWindow();
                int bar;
                try { bar = (fillColor != null && !fillColor.isEmpty())
                        ? Color.parseColor(fillColor)
                        : (dark ? Color.parseColor("#1f2329") : Color.WHITE); }
                catch (Exception e) { bar = dark ? Color.parseColor("#1f2329") : Color.WHITE; }
                w.setStatusBarColor(bar);
                w.setNavigationBarColor(bar);
                MainActivity.this.lastBarColor = bar;
                boolean lightIcons = dark;
                if (fillColor != null && !fillColor.isEmpty()) {
                    double lum = (0.299 * Color.red(bar) + 0.587 * Color.green(bar) + 0.114 * Color.blue(bar));
                    lightIcons = lum < 150;
                }
                int flags = View.SYSTEM_UI_FLAG_LAYOUT_STABLE;
                if (!lightIcons) {
                    if (Build.VERSION.SDK_INT >= 23) flags |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
                    if (Build.VERSION.SDK_INT >= 26) flags |= 0x10;
                }
                w.getDecorView().setSystemUiVisibility(flags);
            }
        };
        runOnUiThread(new Runnable() {
            public void run() {
                if (web != null && fillColor != null && !fillColor.isEmpty()) {
                    web.postOnAnimation(task);
                } else {
                    task.run();
                }
            }
        });
    }

    /** WebView -> Java：主题同步 + 退出二次确认。 */
    private final class ThemeBridge {
        @JavascriptInterface
        public void setBars(final String theme) { applyTheme(theme); }
        @JavascriptInterface
        public void setBars(final String theme, final String fillColor) { applyTheme(theme, fillColor); }

        /** v1.1.39 #3：长按震动反馈（拖拽删除/长按消息菜单共用）。ms 为震动时长。
 *  注：targetSdk=23 编译，android-23 jar 无 VibrationEffect(API26+)，故用旧版 vibrate(long)，全版本兼容。 */
        @JavascriptInterface
        public void vibrate(final long ms) {
            try {
                android.os.Vibrator v = (android.os.Vibrator) getSystemService(VIBRATOR_SERVICE);
                if (v != null) v.vibrate(ms > 0 ? ms : 15);
            } catch (Throwable ignore) { /* 无震动硬件时静默 */ }
        }

        /** 聊天页按返回键时由前端状态机调用。v1.1.42 #1：不再弹系统框，改为回调前端统一对话框 helperExitConfirm()，确认后再 doExit()。 */
        @JavascriptInterface
        public void exitApp() {
            runOnUiThread(new Runnable() {
                public void run() {
                    try { web.evaluateJavascript("if(window.helperExitConfirm)helperExitConfirm();", null); }
                    catch (Exception e) { finish(); }
                }
            });
        }

        /** v1.1.42 #1：前端统一对话框确认后真正退出。 */
        @JavascriptInterface
        public void doExit() {
            runOnUiThread(new Runnable() { public void run() { finish(); } });
        }

        /** v1.1.42 #1 方案C：对话框弹出时把系统状态栏压暗，关闭时还原为基准色（图标明暗按亮度自动反转）。 */
        @JavascriptInterface
        public void setStatusbarDim(final boolean on) {
            if (Build.VERSION.SDK_INT < 21) return;
            runOnUiThread(new Runnable() {
                public void run() {
                    Window w = getWindow();
                    int base = MainActivity.this.lastBarColor;
                    int target = on ? Color.rgb(
                            (int) (Color.red(base) * 0.55),
                            (int) (Color.green(base) * 0.55),
                            (int) (Color.blue(base) * 0.55)) : base;
                    w.setStatusBarColor(target);
                    w.setNavigationBarColor(target);
                    double lum = 0.299 * Color.red(target) + 0.587 * Color.green(target) + 0.114 * Color.blue(target);
                    boolean lightIcons = lum < 150;
                    int flags = View.SYSTEM_UI_FLAG_LAYOUT_STABLE;
                    if (!lightIcons) {
                        if (Build.VERSION.SDK_INT >= 23) flags |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
                        if (Build.VERSION.SDK_INT >= 26) flags |= 0x10;
                    }
                    w.getDecorView().setSystemUiVisibility(flags);
                }
            });
        }

        /** 需求⑩：前端 + 菜单选择图片（转 data URL 回传 JS）。 */
        @JavascriptInterface
        public void pickImage(final String callback) {
            runOnUiThread(new Runnable() {
                public void run() {
                    pendingFileCallback = callback;
                    Intent i = new Intent(Intent.ACTION_GET_CONTENT);
                    i.addCategory(Intent.CATEGORY_OPENABLE);
                    i.setType("image/*");
                    try { startActivityForResult(Intent.createChooser(i, "选择图片"), REQ_IMAGE); }
                    catch (Exception e) { Toast.makeText(MainActivity.this, "无法打开选择器", Toast.LENGTH_SHORT).show(); }
                }
            });
        }

        /** 需求⑩：前端 + 菜单选择文件（文本文件读出内容回传 JS；超出 512KB 截断）。 */
        @JavascriptInterface
        public void pickFile(final String callback) {
            runOnUiThread(new Runnable() {
                public void run() {
                    pendingFileCallback = callback;
                    Intent i = new Intent(Intent.ACTION_GET_CONTENT);
                    i.addCategory(Intent.CATEGORY_OPENABLE);
                    i.setType("*/*");
                    try { startActivityForResult(Intent.createChooser(i, "选择文件"), REQ_FILE); }
                    catch (Exception e) { Toast.makeText(MainActivity.this, "无法打开选择器", Toast.LENGTH_SHORT).show(); }
                }
            });
        }

        /** v1.3.5：原生二进制/JSON 文件选择器（彻底解决 WebView input[type=file] 点不动问题，支持酒馆 PNG/JSON、世界书、备份）。 */
        @JavascriptInterface
        public void pickBinaryFile(final String callback) {
            runOnUiThread(new Runnable() {
                public void run() {
                    pendingFileCallback = callback;
                    Intent i = new Intent(Intent.ACTION_GET_CONTENT);
                    i.addCategory(Intent.CATEGORY_OPENABLE);
                    i.setType("*/*");
                    try { startActivityForResult(Intent.createChooser(i, "选择文件"), REQ_RAW_FILE); }
                    catch (Exception e) { Toast.makeText(MainActivity.this, "无法打开文件选择器", Toast.LENGTH_SHORT).show(); }
                }
            });
        }

        /** v1.2.3：原生剪贴板写入，彻底解决 WebView 在 127.0.0.1 下剪贴板静默失败问题。 */
        @JavascriptInterface
        public String saveBackupFile(final String jsonText) {
            String data = jsonText == null ? "{}" : jsonText;
            java.text.SimpleDateFormat sdf = new java.text.SimpleDateFormat("yyyyMMdd_HHmmss", java.util.Locale.US);
            String fname = "helper_backup_" + sdf.format(new java.util.Date()) + ".json";
            // 1) Android 10+ 优先通过 MediaStore.Downloads 写入公共目录 Download/helper/备份/（无需敏感权限弹窗）
            if (android.os.Build.VERSION.SDK_INT >= 29) {
                try {
                    android.content.ContentValues cv = new android.content.ContentValues();
                    cv.put("_display_name", fname);
                    cv.put("mime_type", "application/json");
                    cv.put("relative_path", "Download/helper/备份");
                    android.net.Uri uri = getContentResolver().insert(
                            android.net.Uri.parse("content://media/external/downloads"), cv);
                    if (uri != null) {
                        java.io.OutputStream os = getContentResolver().openOutputStream(uri);
                        if (os != null) {
                            try { os.write(data.getBytes(java.nio.charset.Charset.forName("UTF-8"))); }
                            finally { os.close(); }
                            return "Download/helper/备份/" + fname;
                        }
                    }
                } catch (Throwable ignored) {}
            }
            // 2) 直接写入公共下载目录 /Download/helper/备份/
            try {
                java.io.File dl = android.os.Environment.getExternalStoragePublicDirectory(
                        android.os.Environment.DIRECTORY_DOWNLOADS);
                java.io.File dir = new java.io.File(new java.io.File(dl, "helper"), "备份");
                if (!dir.exists()) dir.mkdirs();
                java.io.File out = new java.io.File(dir, fname);
                java.io.OutputStreamWriter w = new java.io.OutputStreamWriter(
                        new java.io.FileOutputStream(out), java.nio.charset.Charset.forName("UTF-8"));
                try { w.write(data); } finally { w.close(); }
                return out.getAbsolutePath();
            } catch (Throwable ignored) {}
            // 3) 兜底：外部应用下载目录
            try {
                java.io.File base = getExternalFilesDir(android.os.Environment.DIRECTORY_DOWNLOADS);
                if (base == null) base = getFilesDir();
                java.io.File dir = new java.io.File(new java.io.File(base, "helper"), "备份");
                if (!dir.exists()) dir.mkdirs();
                java.io.File out = new java.io.File(dir, fname);
                java.io.OutputStreamWriter w = new java.io.OutputStreamWriter(
                        new java.io.FileOutputStream(out), java.nio.charset.Charset.forName("UTF-8"));
                try { w.write(data); } finally { w.close(); }
                return out.getAbsolutePath();
            } catch (Exception e) {
                return "ERR:" + e.getMessage();
            }
        }

        @JavascriptInterface
        public void setSelectionMode(final boolean on) {
            allowTextSelection = on;
        }

        @JavascriptInterface
        public void copyText(final String text) {
            runOnUiThread(new Runnable() {
                public void run() {
                    try {
                        android.content.ClipboardManager cm = (android.content.ClipboardManager) getSystemService(CLIPBOARD_SERVICE);
                        if (cm != null) {
                            cm.setPrimaryClip(android.content.ClipData.newPlainText("helper", text == null ? "" : text));
                        }
                    } catch (Throwable ignore) {}
                }
            });
        }

        /** v1.2.3：使用系统默认浏览器打开外部链接。 */
        @JavascriptInterface
        public void openUrl(final String url) {
            if (url == null || (!url.startsWith("http://") && !url.startsWith("https://"))) return;
            runOnUiThread(new Runnable() {
                public void run() {
                    try {
                        Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        startActivity(intent);
                    } catch (Exception e) {
                        Toast.makeText(MainActivity.this, "无法打开链接", Toast.LENGTH_SHORT).show();
                    }
                }
            });
        }
    }

    // v1.1.42 #1：原生 confirmExit() 系统退出框已删除——退出改走前端统一对话框
    // (exitApp→helperExitConfirm→askConfirm→doExit)。AlertDialog/DialogInterface import 仍由 onJsConfirm 兜底使用。

    /** 选择结果回传：图片按视觉载荷压缩；文本按 UTF-8 解码；二进制不再当文本乱码。 */
    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQ_CHOOSER) {
            android.webkit.ValueCallback<Uri[]> cb = fileChooserCallback;
            fileChooserCallback = null;
            if (cb != null) {
                Uri[] uris = null;
                if (resultCode == RESULT_OK && data != null) {
                    if (data.getData() != null) {
                        uris = new Uri[] { data.getData() };
                    } else if (data.getClipData() != null && data.getClipData().getItemCount() > 0) {
                        int cnt = data.getClipData().getItemCount();
                        uris = new Uri[cnt];
                        for (int i = 0; i < cnt; i++) uris[i] = data.getClipData().getItemAt(i).getUri();
                    }
                }
                cb.onReceiveValue(uris);
            }
            return;
        }
        if (requestCode == REQ_RAW_FILE && web != null) {
            final String cb = pendingFileCallback;
            pendingFileCallback = "";
            if (resultCode != RESULT_OK || data == null || data.getData() == null || cb.length() == 0) return;
            final Uri uri = data.getData();
            new Thread(new Runnable() {
                public void run() {
                    String jsArgs = "null";
                    try {
                        String name = displayName(uri);
                        byte[] raw = readAllBytes(getContentResolver().openInputStream(uri));
                        if (raw.length > 30 * 1024 * 1024) {
                            jsArgs = new org.json.JSONObject().put("error", "文件超过 30MB 限制").toString();
                        } else if (isPng(raw)) {
                            // v1.3.6：大体积酒馆 PNG 卡直接在原生 Java 解析 tEXt(chara/ccv3) 与 96x96 头像，彻底解决 8MB 限制与 JS 栈溢出
                            String charaJson = extractPngCharaJson(raw);
                            String avatarUrl = makePngAvatarDataUrl(raw);
                            String fullImg = makeFullImageDataUrl(raw);
                            org.json.JSONObject o = new org.json.JSONObject()
                                    .put("name", name)
                                    .put("isPng", true)
                                    .put("charaJson", charaJson == null ? "" : charaJson)
                                    .put("avatar", avatarUrl == null ? "" : avatarUrl)
                                    .put("fullImage", fullImg == null ? "" : fullImg);
                            jsArgs = o.toString();
                        } else {
                            String b64 = android.util.Base64.encodeToString(raw, android.util.Base64.NO_WRAP);
                            jsArgs = new org.json.JSONObject().put("name", name).put("base64", b64).toString();
                        }
                    } catch (Exception e) {
                        try { jsArgs = new org.json.JSONObject().put("error", "读取失败：" + e.getMessage()).toString(); }
                        catch (Exception ignored) {}
                    }
                    final String call = "window." + cb + "&&window." + cb + "(" + jsArgs + ");";
                    runOnUiThread(new Runnable() {
                        public void run() {
                            if (web != null) web.evaluateJavascript(call, null);
                        }
                    });
                }
            }).start();
            return;
        }
        if ((requestCode != REQ_IMAGE && requestCode != REQ_FILE) || web == null) return;
        final String cb = pendingFileCallback;
        pendingFileCallback = "";
        if (resultCode != RESULT_OK || data == null || data.getData() == null || cb.length() == 0) return;
        final Uri uri = data.getData();
        final int req = requestCode;
        new Thread(new Runnable() {
            public void run() {
                String jsArgs = "null";
                try {
                    String name = displayName(uri);
                    String mime = getContentResolver().getType(uri);
                    if (mime == null) mime = "";
                    byte[] raw = readAllBytes(getContentResolver().openInputStream(uri));
                    boolean image = req == REQ_IMAGE || mime.startsWith("image/")
                            || isPng(raw) || isJpeg(raw);
                    if (image) {
                        // 需求⑨：不再是「>512KB 直接丢弃」，而是等比压缩 + JPEG 质量递减
                        byte[] small = compressImage(raw);
                        String du = "data:image/jpeg;base64,"
                                + android.util.Base64.encodeToString(small, android.util.Base64.NO_WRAP);
                        jsArgs = new org.json.JSONObject()
                                .put("name", name).put("data", du).toString();
                    } else if (isBinary(raw)) {
                        // 需求⑩：PDF/压缩包等二进制不再 new String() 出乱码气泡
                        jsArgs = new org.json.JSONObject().put("name", name)
                                .put("error", "「" + name + "」是二进制文件（非文本），不能当文字发送；"
                                        + "图片请用「＋ → 图片」，其他文件请先转成 txt/md/csv/json。").toString();
                    } else {
                        String text = decodeText(raw);
                        boolean cut = text.length() > 200000;
                        if (cut) text = text.substring(0, 200000);
                        jsArgs = new org.json.JSONObject().put("name", name)
                                .put("text", text)
                                .put("note", cut ? "内容过长已截断到 200000 字符" : "").toString();
                    }
                } catch (Exception e) {
                    try {
                        jsArgs = new org.json.JSONObject()
                                .put("error", "读取失败：" + e.getMessage()).toString();
                    } catch (Exception ignored) { jsArgs = "null"; }
                }
                final String args = jsArgs;
                runOnUiThread(new Runnable() {
                    public void run() {
                        // 用 evaluateJavascript 而不是 loadUrl("javascript:...")：
                        // 后者把字符串当 URL，base64 里的 '+' 会被解成空格，图片直接损坏。
                        web.evaluateJavascript(
                                "(function(){try{" + cb + "(" + args + ");}catch(e){}})()", null);
                    }
                });
            }
        }, "picker").start();
    }

    private static byte[] readAllBytes(InputStream in) throws Exception {
        if (in == null) throw new Exception("无法打开文件");
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int n;
        while ((n = in.read(buf)) != -1) {
            out.write(buf, 0, n);
            if (out.size() > 12 * 1024 * 1024) break;   // 防御超大文件 OOM
        }
        in.close();
        return out.toByteArray();
    }

    private String displayName(Uri uri) {
        Cursor c = null;
        try {
            c = getContentResolver().query(uri, null, null, null, null);
            if (c != null && c.moveToFirst()) {
                int i = c.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (i >= 0) {
                    String n = c.getString(i);
                    if (n != null && n.length() > 0) return n;
                }
            }
        } catch (Exception ignored) {
        } finally { if (c != null) try { c.close(); } catch (Exception ignored) {} }
        String p = uri.getLastPathSegment();
        return p == null || p.length() == 0 ? "附件" : p;
    }

    private static boolean isPng(byte[] b) {
        return b.length > 8 && (b[0] & 0xff) == 0x89 && b[1] == 'P' && b[2] == 'N' && b[3] == 'G';
    }
    private static boolean isJpeg(byte[] b) {
        return b.length > 4 && (b[0] & 0xff) == 0xff && (b[1] & 0xff) == 0xd8;
    }

    /** 二进制判定：NUL 字节或 UTF-8 解码出现替换字符，都视为不可当文本。 */
    private static boolean isBinary(byte[] b) {
        int n = Math.min(b.length, 8192);
        for (int i = 0; i < n; i++) if (b[i] == 0) return true;
        try {
            String s = new String(b, "UTF-8");
            return s.indexOf('\ufffd') >= 0;
        } catch (Exception e) { return true; }
    }

    /** UTF-8 / UTF-16 BOM 兼容，去 BOM 后返回纯文本。 */
    private static String decodeText(byte[] b) throws Exception {
        if (b.length >= 3 && (b[0] & 0xff) == 0xef && (b[1] & 0xff) == 0xbb && (b[2] & 0xff) == 0xbf)
            return new String(b, 3, b.length - 3, "UTF-8");
        if (b.length >= 2 && (b[0] & 0xff) == 0xff && (b[1] & 0xff) == 0xfe)
            return new String(b, "UTF-16LE");
        if (b.length >= 2 && (b[0] & 0xff) == 0xfe && (b[1] & 0xff) == 0xff)
            return new String(b, "UTF-16BE");
        return new String(b, "UTF-8");
    }

    /** 等比缩到最长边 1024，JPEG 质量从 85 递减直到 ≤900KB；避免「图片过大」与坏图。 */
    private static byte[] compressImage(byte[] raw) throws Exception {
        BitmapFactory.Options bounds = new BitmapFactory.Options();
        bounds.inJustDecodeBounds = true;
        BitmapFactory.decodeByteArray(raw, 0, raw.length, bounds);
        int w = bounds.outWidth > 0 ? bounds.outWidth : 1024;
        int h = bounds.outHeight > 0 ? bounds.outHeight : 1024;
        int sample = 1;
        while (w / sample > 2048 || h / sample > 2048) sample *= 2;
        BitmapFactory.Options opt = new BitmapFactory.Options();
        opt.inSampleSize = sample;
        Bitmap bm = BitmapFactory.decodeByteArray(raw, 0, raw.length, opt);
        if (bm == null) throw new Exception("图片解码失败（格式不支持或文件损坏）");
        float scale = Math.min(1f, 1024f / Math.max(bm.getWidth(), bm.getHeight()));
        if (scale < 1f) {
            Bitmap smaller = Bitmap.createScaledBitmap(bm,
                    Math.max(1, Math.round(bm.getWidth() * scale)),
                    Math.max(1, Math.round(bm.getHeight() * scale)), true);
            if (smaller != bm) { bm.recycle(); bm = smaller; }
        }
        int q = 85;
        byte[] out;
        do {
            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            bm.compress(Bitmap.CompressFormat.JPEG, q, bos);
            out = bos.toByteArray();
            q -= 10;
        } while (out.length > 900 * 1024 && q >= 35);
        bm.recycle();
        return out;
    }

    /** 启动时读一次已保存主题，避免深色用户每次冷启动闪一下白。 */
    private String savedTheme(File dir) {
        try {
            File f = new File(dir, "prefs.json");
            if (!f.exists()) return "light";
            java.io.RandomAccessFile raf = new java.io.RandomAccessFile(f, "r");
            byte[] b = new byte[(int) raf.length()];
            raf.readFully(b); raf.close();
            String t = new org.json.JSONObject(new String(b, "UTF-8")).optString("theme", "light");
            return "dark".equals(t) ? "dark" : "light";
        } catch (Exception e) {
            return "light";
        }
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        File dir = getFilesDir();
        Settings settings = new Settings(new File(dir, "settings.json"));
        Store store = new Store(new File(dir, "agents.json"));
        Channels channels = new Channels(new File(dir, "channels.json"));
        Skills skills = new Skills(new File(dir, "skills.json"));
        Tools tools = new Tools(new File(dir, "toolfiles"));
        byte[] page;
        try {
            page = readAsset("index.html");
        } catch (Exception e) {
            Toast.makeText(this, "前端页面缺失: " + e.getMessage(), Toast.LENGTH_LONG).show();
            finish();
            return;
        }

        try {
            gateway = new LocalGateway(settings, store, page, channels, skills, tools);
            gateway.setAssetProvider(new LocalGateway.AssetProvider() {
                public byte[] read(String relPath) {
                    try { return readAsset(relPath); } catch (Exception e) { return null; }
                }
            });
            final android.content.Context appCtx = getApplicationContext();
            gateway.setBackgroundHost(new LocalGateway.BackgroundHost() {
                public void onActiveJobsChanged(int activeCount) {
                    if (activeCount > 0) GenerationService.startRunning(appCtx, activeCount);
                    else GenerationService.stopRunning(appCtx);
                }
                public void onReplyFinished(String agentId, String agentName, String preview, boolean failed, boolean notifyEnabled, boolean hasActiveViewer) {
                    if (notifyEnabled && (!isAppInForeground || !hasActiveViewer)) {
                        GenerationService.notifyReplyDone(appCtx, agentName, preview, failed);
                    }
                }
            });
            gateway.start();
        } catch (Exception e) {
            Toast.makeText(this, "本地服务启动失败: " + e.getMessage(), Toast.LENGTH_LONG).show();
            finish();
            return;
        }

        applyTheme(savedTheme(dir));
        // v1.3.0：自定义 WebView 子类，在非输入框区域拦截 startActionMode，彻底屏蔽小米等系统的长按识字/一键直达复制弹窗
        web = new WebView(this) {
            private boolean isEditableHit() {
                if (allowTextSelection) return true;
                WebView.HitTestResult hit = getHitTestResult();
                return hit != null && hit.getType() == WebView.HitTestResult.EDIT_TEXT_TYPE;
            }
            @Override
            public ActionMode startActionMode(ActionMode.Callback callback) {
                if (!isEditableHit()) return null;
                return super.startActionMode(callback);
            }
            @Override
            public ActionMode startActionMode(ActionMode.Callback callback, int type) {
                if (!isEditableHit()) return null;
                return super.startActionMode(callback, type);
            }
            @Override
            public boolean performLongClick() {
                if (!isEditableHit()) return true;
                return super.performLongClick();
            }
        };
        // 让 WebView 自己避开状态栏与底部手势区（旧 C 方案漏了这步，才出现顶栏重叠/底栏贴边）
        web.setFitsSystemWindows(true);
        setContentView(web, new ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        WebSettings ws = web.getSettings();
        ws.setJavaScriptEnabled(true);
        ws.setDomStorageEnabled(true);          // 页面 fetch/localStorage 需要
        ws.setAllowFileAccess(false);           // 不经 file://，减少本地文件暴露
        ws.setAllowFileAccessFromFileURLs(false);
        ws.setAllowUniversalAccessFromFileURLs(false);
        ws.setTextZoom(100);                    // v1.2.3：锁定缩放，防止系统大字体撑爆顶栏与输入栏
        ws.setSupportZoom(false);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        // v1.2.9：拦截非输入区原生系统长按识字/复制菜单（避免长按删除智能体触发手机复制），保留输入框粘贴
        web.setOnLongClickListener(new View.OnLongClickListener() {
            @Override
            public boolean onLongClick(View v) {
                WebView.HitTestResult hit = web.getHitTestResult();
                int type = hit != null ? hit.getType() : WebView.HitTestResult.UNKNOWN_TYPE;
                if (allowTextSelection || type == WebView.HitTestResult.EDIT_TEXT_TYPE) return false;
                return true;
            }
        });
        web.addJavascriptInterface(new ThemeBridge(), "AppBridge");
        web.setWebChromeClient(new android.webkit.WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, android.webkit.ValueCallback<Uri[]> cb, FileChooserParams params) {
                if (fileChooserCallback != null) {
                    try { fileChooserCallback.onReceiveValue(null); } catch (Exception ignored) {}
                }
                fileChooserCallback = cb;
                Intent intent = new Intent(Intent.ACTION_GET_CONTENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("*/*");
                try {
                    startActivityForResult(Intent.createChooser(intent, "选择文件"), REQ_CHOOSER);
                    return true;
                } catch (Exception e) {
                    fileChooserCallback = null;
                    return false;
                }
            }
        });
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                if (url != null && (url.startsWith("http://") || url.startsWith("https://"))
                        && !url.startsWith("http://127.0.0.1:")) {
                    try {
                        Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        startActivity(intent);
                        return true;
                    } catch (Exception ignored) {}
                }
                return false;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onJsConfirm(WebView view, String url, String message, final JsResult result) {
                new AlertDialog.Builder(MainActivity.this)
                        .setMessage(message)
                        .setPositiveButton("确定", new DialogInterface.OnClickListener() {
                            public void onClick(DialogInterface d, int which) { result.confirm(); }
                        })
                        .setNegativeButton("取消", new DialogInterface.OnClickListener() {
                            public void onClick(DialogInterface d, int which) { result.cancel(); }
                        })
                        .setOnCancelListener(new DialogInterface.OnCancelListener() {
                            public void onCancel(DialogInterface d) { result.cancel(); }
                        })
                        .show();
                return true;
            }
        });
        web.loadUrl("http://127.0.0.1:" + gateway.port() + "/");
    }

    private byte[] readAsset(String name) throws Exception {
        InputStream in = getAssets().open(name);
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[4096];
        int n;
        while ((n = in.read(buf)) != -1) out.write(buf, 0, n);
        in.close();
        return out.toByteArray();
    }

    @Override
    public boolean onKeyDown(int keyCode, KeyEvent event) {
        if (keyCode == KeyEvent.KEYCODE_BACK && web != null) {
            // 页面级返回由前端状态机处理：设置/技能页→聊天，聊天页→二次确认退出
            web.loadUrl("javascript:(function(){if(window.onHardwareBack)onHardwareBack();})()");
            return true;
        }
        return super.onKeyDown(keyCode, event);
    }

    @Override
    protected void onResume() {
        super.onResume();
        isAppInForeground = true;
    }

    @Override
    protected void onPause() {
        isAppInForeground = false;
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        isAppInForeground = false;
        GenerationService.stopRunning(getApplicationContext());
        if (gateway != null) gateway.stop();
        if (web != null) {
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }

    /** v1.3.6：原生解析 SillyTavern PNG 卡中的 tEXt (chara / ccv3) Base64 JSON，支持任意超大高清图零栈溢出。 */
    private static String extractPngCharaJson(byte[] bytes) {
        if (bytes == null || bytes.length < 16) return "";
        int off = 8;
        while (off + 8 <= bytes.length) {
            int len = ((bytes[off] & 0xFF) << 24) | ((bytes[off + 1] & 0xFF) << 16)
                    | ((bytes[off + 2] & 0xFF) << 8) | (bytes[off + 3] & 0xFF);
            if (len < 0 || off + 8 + len > bytes.length) break;
            String type = new String(bytes, off + 4, 4, java.nio.charset.Charset.forName("ISO-8859-1"));
            int start = off + 8;
            int end = start + len;
            if ("tEXt".equals(type)) {
                int sep = start;
                while (sep < end && bytes[sep] != 0) sep++;
                String kw = new String(bytes, start, sep - start, java.nio.charset.Charset.forName("ISO-8859-1")).toLowerCase(java.util.Locale.US);
                if ("chara".equals(kw) || "ccv3".equals(kw)) {
                    try {
                        String b64 = new String(bytes, sep + 1, end - sep - 1, java.nio.charset.Charset.forName("ISO-8859-1")).replaceAll("\\s+", "");
                        byte[] decoded = android.util.Base64.decode(b64, android.util.Base64.DEFAULT);
                        return new String(decoded, java.nio.charset.Charset.forName("UTF-8"));
                    } catch (Throwable ignored) {}
                }
            }
            off = end + 4;
        }
        return "";
    }

    /** v1.3.6：将酒馆 PNG 卡裁剪缩放为 96x96 轻巧 JPEG 头像 DataURL。 */
    /** v1.5.9：保留原始比例与高清画质供头像剪裁器显示原图（仅对超大图做等比上限保护，绝不预裁切）。 */
    private static String makeFullImageDataUrl(byte[] raw) {
        if (raw == null || raw.length == 0) return "";
        try {
            if (raw.length <= 2 * 1024 * 1024) {
                return "data:image/png;base64," + android.util.Base64.encodeToString(raw, android.util.Base64.NO_WRAP);
            }
            android.graphics.Bitmap bmp = android.graphics.BitmapFactory.decodeByteArray(raw, 0, raw.length);
            if (bmp == null) return "";
            int w = bmp.getWidth(), h = bmp.getHeight();
            int maxDim = Math.max(w, h);
            android.graphics.Bitmap scaled = bmp;
            if (maxDim > 1440) {
                float r = 1440f / (float) maxDim;
                scaled = android.graphics.Bitmap.createScaledBitmap(bmp, Math.max(1, Math.round(w * r)), Math.max(1, Math.round(h * r)), true);
                if (scaled != bmp) bmp.recycle();
            }
            java.io.ByteArrayOutputStream baos = new java.io.ByteArrayOutputStream();
            scaled.compress(android.graphics.Bitmap.CompressFormat.JPEG, 92, baos);
            scaled.recycle();
            return "data:image/jpeg;base64," + android.util.Base64.encodeToString(baos.toByteArray(), android.util.Base64.NO_WRAP);
        } catch (Throwable ignored) { return ""; }
    }

    private static String makePngAvatarDataUrl(byte[] raw) {
        try {
            android.graphics.BitmapFactory.Options opts = new android.graphics.BitmapFactory.Options();
            opts.inJustDecodeBounds = true;
            android.graphics.BitmapFactory.decodeByteArray(raw, 0, raw.length, opts);
            int minSide = Math.min(opts.outWidth, opts.outHeight);
            int sample = 1;
            while (minSide / (sample * 2) >= 192) sample *= 2;
            opts.inJustDecodeBounds = false;
            opts.inSampleSize = sample;
            android.graphics.Bitmap bmp = android.graphics.BitmapFactory.decodeByteArray(raw, 0, raw.length, opts);
            if (bmp == null) return "";
            int w = bmp.getWidth(), h = bmp.getHeight();
            int side = Math.min(w, h);
            int x = (w - side) / 2, y = (h - side) / 2;
            android.graphics.Bitmap sq = android.graphics.Bitmap.createBitmap(bmp, x, y, side, side);
            android.graphics.Bitmap scaled = android.graphics.Bitmap.createScaledBitmap(sq, 96, 96, true);
            java.io.ByteArrayOutputStream baos = new java.io.ByteArrayOutputStream();
            scaled.compress(android.graphics.Bitmap.CompressFormat.JPEG, 80, baos);
            if (scaled != sq) scaled.recycle();
            if (sq != bmp) sq.recycle();
            bmp.recycle();
            return "data:image/jpeg;base64," + android.util.Base64.encodeToString(baos.toByteArray(), android.util.Base64.NO_WRAP);
        } catch (Throwable ignored) {
            return "";
        }
    }
}
