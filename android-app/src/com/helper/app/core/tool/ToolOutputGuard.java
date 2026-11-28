package com.helper.app.core.tool;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStreamWriter;
import java.io.Writer;
import java.nio.charset.Charset;

/**
 * Operit 风格工具大输出保护器：
 * 当单个工具返回内容超过阈值时，自动将完整输出落盘到沙箱 tool_outputs/ 目录，
 * 仅回传精简摘要与落盘路径，提示模型使用 read_file 分段读取，避免撑爆上下文窗口。
 */
public final class ToolOutputGuard {
    private static final Charset UTF8 = Charset.forName("UTF-8");
    private static final int MAX_INLINE_CHARS = 10000;
    private static final int PREVIEW_CHARS = 3500;

    private final File sandboxRoot;

    public ToolOutputGuard(File sandboxRoot) {
        this.sandboxRoot = sandboxRoot;
    }

    public String guard(String toolId, JSONObject rawResult) {
        if (rawResult == null) return "{}";
        String full = rawResult.toString();
        if (full.length() <= MAX_INLINE_CHARS) {
            return full;
        }
        String savedRelPath = saveOverflow(toolId, full);
        JSONObject compact = new JSONObject();
        try {
            compact.put("ok", rawResult.optBoolean("ok", !rawResult.has("error")));
            compact.put("truncated", true);
            compact.put("originalLength", full.length());
            compact.put("preview", full.substring(0, Math.min(PREVIEW_CHARS, full.length())) + "\n...（后续内容已截断）");
            if (savedRelPath != null) {
                compact.put("savedFile", savedRelPath);
                compact.put("hint", "完整输出已自动保存到沙箱文件 " + savedRelPath + "，如需查看后续内容请调用 read_file 分段读取。");
            }
        } catch (JSONException ignored) {}
        return compact.toString();
    }

    private String saveOverflow(String toolId, String content) {
        if (sandboxRoot == null) return null;
        try {
            File dir = new File(sandboxRoot, "tool_outputs");
            if (!dir.exists()) dir.mkdirs();
            String safeId = (toolId == null ? "tool" : toolId).replaceAll("[^a-zA-Z0-9_\\-]", "_");
            String name = safeId + "_" + System.currentTimeMillis() + ".txt";
            File out = new File(dir, name);
            Writer w = new OutputStreamWriter(new FileOutputStream(out), UTF8);
            try {
                w.write(content);
            } finally {
                w.close();
            }
            return "tool_outputs/" + name;
        } catch (Exception e) {
            return null;
        }
    }
}
