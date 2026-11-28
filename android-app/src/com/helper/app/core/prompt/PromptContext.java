package com.helper.app.core.prompt;

import org.json.JSONArray;

import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.TimeZone;

/**
 * 单轮对话的动态提示词上下文，集中提供实时变量、工具目录、附件状态与运行时信息。
 */
public final class PromptContext {
    public String agentId = "";
    public String agentName = "小助手";
    public String agentSetting = "";
    public String sessionId = "";
    public String channelId = "";
    public String modelName = "";
    public String protocol = "openai";

    public String guideText = "";
    public String manualText = "";
    public String profileContent = "";
    public boolean profileEnabled = true;

    public String reasoningEffort = "high";
    public boolean reasoningParamOn = false;
    public boolean agentLoopEnabled = true;

    public String skillPrompt = "";
    public String attachmentSummary = "";
    public String recalledMemories = "";
    public JSONArray toolsCatalog = null;
    public String sandboxDir = "/data/data/com.helper.app/files/toolfiles";

    private final long timestampMs;

    public PromptContext() {
        this.timestampMs = System.currentTimeMillis();
    }

    public Map<String, String> variables() {
        Map<String, String> vars = new HashMap<String, String>();
        Date now = new Date(timestampMs);
        TimeZone tz = TimeZone.getDefault();
        SimpleDateFormat dateFmt = new SimpleDateFormat("yyyy-MM-dd", Locale.US);
        SimpleDateFormat timeFmt = new SimpleDateFormat("HH:mm:ss", Locale.US);
        SimpleDateFormat fullFmt = new SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.US);
        SimpleDateFormat weekFmt = new SimpleDateFormat("EEEE", Locale.CHINA);

        vars.put("current_date", dateFmt.format(now));
        vars.put("current_time", timeFmt.format(now));
        vars.put("current_datetime", fullFmt.format(now));
        vars.put("current_weekday", weekFmt.format(now));
        vars.put("timezone", tz.getID());
        vars.put("agent_name", agentName == null ? "" : agentName);
        vars.put("model_name", modelName == null ? "" : modelName);
        vars.put("protocol", protocol == null ? "openai" : protocol);
        vars.put("sandbox_dir", sandboxDir == null ? "" : sandboxDir);
        vars.put("tool_count", String.valueOf(toolsCatalog == null ? 0 : toolsCatalog.length()));
        return vars;
    }

    public String renderTemplate(String raw) {
        if (raw == null || raw.length() == 0 || raw.indexOf("{{") < 0) return raw == null ? "" : raw;
        String out = raw;
        Map<String, String> vars = variables();
        for (Map.Entry<String, String> e : vars.entrySet()) {
            String token = "{{" + e.getKey() + "}}";
            if (out.indexOf(token) >= 0) {
                out = out.replace(token, e.getValue());
            }
        }
        return out;
    }
}
