package com.helper.app.core.plugin;

import org.json.JSONException;
import org.json.JSONObject;

/**
 * Operit ToolPkg 轻量插件定义模型。
 * 支持两类实用插件：
 *   - prompt_hook：提示词钩子插件，启用后自动挂载进 SystemPromptEngine 动态注入段落
 *   - http_tool：自定义 HTTP 工具插件，启用后自动注册进 ToolRegistry 供 AI 实时调用
 */
public final class PluginDefinition {
    public static final String TYPE_PROMPT_HOOK = "prompt_hook";
    public static final String TYPE_HTTP_TOOL = "http_tool";

    public final String id;
    public final String name;
    public final String type;
    public final String description;
    public final boolean enabled;
    public final String content;      // prompt_hook 正文
    public final String toolId;       // http_tool 注册的工具 ID
    public final String httpUrl;      // http_tool 请求地址（支持 {{param}} 占位符）
    public final String httpMethod;   // GET / POST
    public final String paramsSpec;   // 参数说明 JSON

    public PluginDefinition(
            String id, String name, String type, String description, boolean enabled,
            String content, String toolId, String httpUrl, String httpMethod, String paramsSpec) {
        this.id = id == null ? "" : id;
        this.name = name == null ? "" : name;
        this.type = TYPE_HTTP_TOOL.equals(type) ? TYPE_HTTP_TOOL : TYPE_PROMPT_HOOK;
        this.description = description == null ? "" : description;
        this.enabled = enabled;
        this.content = content == null ? "" : content;
        this.toolId = toolId == null ? "" : toolId;
        this.httpUrl = httpUrl == null ? "" : httpUrl;
        this.httpMethod = "POST".equalsIgnoreCase(httpMethod) ? "POST" : "GET";
        this.paramsSpec = (paramsSpec == null || paramsSpec.trim().length() == 0) ? "{}" : paramsSpec.trim();
    }

    public JSONObject toJson() {
        JSONObject o = new JSONObject();
        try {
            o.put("id", id);
            o.put("name", name);
            o.put("type", type);
            o.put("description", description);
            o.put("enabled", enabled);
            o.put("content", content);
            o.put("toolId", toolId);
            o.put("httpUrl", httpUrl);
            o.put("httpMethod", httpMethod);
            o.put("paramsSpec", paramsSpec);
        } catch (JSONException ignored) {}
        return o;
    }

    public static PluginDefinition fromJson(JSONObject o) {
        if (o == null) return null;
        return new PluginDefinition(
                o.optString("id", ""),
                o.optString("name", ""),
                o.optString("type", TYPE_PROMPT_HOOK),
                o.optString("description", ""),
                o.optBoolean("enabled", false),
                o.optString("content", ""),
                o.optString("toolId", ""),
                o.optString("httpUrl", ""),
                o.optString("httpMethod", "GET"),
                o.optString("paramsSpec", "{}")
        );
    }
}
