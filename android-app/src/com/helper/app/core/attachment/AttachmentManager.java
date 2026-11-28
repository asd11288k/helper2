package com.helper.app.core.attachment;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/**
 * Operit 风格统一图片与附件池管理器：
 * 校验本轮请求附带的图片视觉载荷（data URL），统计张数与字节大小，
 * 并在内存中保留最近附件摘要供动态提示词与 /attachments 诊断接口使用。
 */
public final class AttachmentManager {
    private static final int MAX_RECENT = 20;
    private static final int MAX_IMAGES_PER_TURN = 8;

    private final List<JSONObject> recent = new ArrayList<JSONObject>();

    public synchronized JSONArray inspectAndNormalizeImages(JSONArray rawImages) {
        if (rawImages == null || rawImages.length() == 0) return null;
        JSONArray valid = new JSONArray();
        int limit = Math.min(rawImages.length(), MAX_IMAGES_PER_TURN);
        for (int i = 0; i < limit; i++) {
            String item = rawImages.optString(i, "").trim();
            if (item.length() == 0) continue;
            if (!item.startsWith("data:image/")) continue;
            valid.put(item);
            recordMeta("image", extractMime(item), estimateBase64Bytes(item));
        }
        return valid.length() == 0 ? null : valid;
    }

    public synchronized String summaryForPrompt(JSONArray images) {
        if (images == null || images.length() == 0) return "";
        long totalKb = 0;
        for (int i = 0; i < images.length(); i++) {
            totalKb += Math.max(1, estimateBase64Bytes(images.optString(i, "")) / 1024);
        }
        return "本轮用户附带了 " + images.length() + " 张图片视觉载荷（约 " + totalKb + " KB）。";
    }

    public synchronized JSONArray recentList() {
        JSONArray out = new JSONArray();
        for (int i = 0; i < recent.size(); i++) out.put(recent.get(i));
        return out;
    }

    private void recordMeta(String kind, String mime, long bytes) {
        JSONObject o = new JSONObject();
        try {
            o.put("ts", System.currentTimeMillis());
            o.put("kind", kind);
            o.put("mime", mime);
            o.put("bytes", bytes);
            recent.add(o);
            while (recent.size() > MAX_RECENT) recent.remove(0);
        } catch (JSONException ignored) {}
    }

    private static String extractMime(String dataUrl) {
        int semi = dataUrl.indexOf(';');
        if (semi > 5) return dataUrl.substring(5, semi);
        return "image/jpeg";
    }

    private static long estimateBase64Bytes(String dataUrl) {
        int comma = dataUrl.indexOf(',');
        if (comma < 0) return dataUrl.length();
        int b64Len = dataUrl.length() - comma - 1;
        return (long) (b64Len * 0.75);
    }
}
