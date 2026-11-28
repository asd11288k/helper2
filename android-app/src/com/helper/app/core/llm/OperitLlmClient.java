package com.helper.app.core.llm;

import com.helper.app.Upstream;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.Charset;
import java.util.Iterator;

/**
 * Operit 原生 Function Calling 大模型通信引擎（OpenAI 兼容标准协议）。
 * 1. 自动把 ToolRegistry 工具定义转为标准 OpenAI tools JSON Schema。
 * 2. 完整解析原生 tool_calls、content 与 reasoning_content。
 * 3. 若上游不支持 tools 参数（返回 400/422），自动剥离 tools 降级重试，零感知兜底。
 */
public final class OperitLlmClient {
    private static final Charset UTF8 = Charset.forName("UTF-8");

    public static final class LlmResponse {
        public final boolean ok;
        public final int httpCode;
        public final String content;
        public final String reasoning;
        public final JSONArray toolCalls;   // 标准 OpenAI tool_calls 数组
        public final String error;

        public LlmResponse(boolean ok, int httpCode, String content, String reasoning, JSONArray toolCalls, String error) {
            this.ok = ok;
            this.httpCode = httpCode;
            this.content = content == null ? "" : content;
            this.reasoning = reasoning == null ? "" : reasoning;
            this.toolCalls = toolCalls;
            this.error = error == null ? "" : error;
        }

        public boolean hasToolCalls() {
            return toolCalls != null && toolCalls.length() > 0;
        }

        public String formattedAnswer() {
            String c = content.trim();
            String r = reasoning.trim();
            if (r.length() > 0 && c.indexOf("<think>") < 0) {
                return "<think>\n" + r + "\n</think>\n" + c;
            }
            return c;
        }
    }

    private OperitLlmClient() {}

    /**
     * 将 ToolRegistry.listJson() 转换为标准 OpenAI Function Calling tools 数组。
     */
    public static JSONArray buildOpenAiTools(JSONArray toolDefs) {
        JSONArray tools = new JSONArray();
        if (toolDefs == null) return tools;
        for (int i = 0; i < toolDefs.length(); i++) {
            JSONObject t = toolDefs.optJSONObject(i);
            if (t == null) continue;
            if ("deny".equals(t.optString("permission", "auto"))) continue;
            String id = t.optString("id", "").trim();
            if (id.length() == 0) continue;
            String desc = t.optString("desc", t.optString("description", t.optString("name", id)));
            String paramsRaw = t.optString("params", "{}");
            try {
                JSONObject schema = parseParamsToJsonSchema(paramsRaw);
                JSONObject fn = new JSONObject();
                fn.put("name", id);
                fn.put("description", desc);
                fn.put("parameters", schema);
                tools.put(new JSONObject().put("type", "function").put("function", fn));
            } catch (JSONException ignored) {}
        }
        return tools;
    }

    private static JSONObject parseParamsToJsonSchema(String paramsRaw) throws JSONException {
        JSONObject schema = new JSONObject();
        schema.put("type", "object");
        JSONObject props = new JSONObject();
        try {
            JSONObject sample = new JSONObject(paramsRaw == null || paramsRaw.length() == 0 ? "{}" : paramsRaw);
            Iterator<String> it = sample.keys();
            while (it.hasNext()) {
                String k = it.next();
                Object val = sample.opt(k);
                JSONObject prop = new JSONObject();
                if (val instanceof Number) {
                    prop.put("type", "integer");
                } else if (val instanceof Boolean) {
                    prop.put("type", "boolean");
                } else {
                    prop.put("type", "string");
                    String hint = String.valueOf(val);
                    if (hint.length() > 0) prop.put("description", hint);
                }
                props.put(k, prop);
            }
        } catch (Exception ignored) {}
        schema.put("properties", props);
        return schema;
    }

    public static LlmResponse chatWithTools(
            String baseUrl, String apiKey, String model,
            JSONArray messages, JSONArray openAiTools, String reasoningEffort) {
        LlmResponse res = sendOnce(baseUrl, apiKey, model, messages, openAiTools, reasoningEffort);
        // 若上游不支持 tools 参数（常见 400/422），自动剥离 tools 降级重试一次
        if (!res.ok && openAiTools != null && openAiTools.length() > 0
                && (res.httpCode == 400 || res.httpCode == 422)) {
            LlmResponse fallback = sendOnce(baseUrl, apiKey, model, messages, null, reasoningEffort);
            if (fallback.ok) return fallback;
        }
        return res;
    }

    private static LlmResponse sendOnce(
            String baseUrl, String apiKey, String model,
            JSONArray messages, JSONArray openAiTools, String reasoningEffort) {
        HttpURLConnection conn = null;
        try {
            JSONObject req = new JSONObject();
            req.put("model", model);
            req.put("stream", false);
            req.put("messages", messages);
            if (openAiTools != null && openAiTools.length() > 0) {
                req.put("tools", openAiTools);
                req.put("tool_choice", "auto");
            }
            if (reasoningEffort != null && reasoningEffort.length() > 0) {
                req.put("reasoning_effort", reasoningEffort);
            }

            URL url = new URL(Upstream.chatUrl(baseUrl));
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(20000);
            conn.setReadTimeout(120000);
            conn.setDoOutput(true);
            conn.setRequestProperty("Content-Type", "application/json; charset=utf-8");
            if (apiKey != null && apiKey.length() > 0) {
                conn.setRequestProperty("Authorization", "Bearer " + apiKey);
            }
            OutputStream os = conn.getOutputStream();
            try { os.write(req.toString().getBytes(UTF8)); } finally { os.close(); }

            int code = conn.getResponseCode();
            InputStream in = code >= 400 ? conn.getErrorStream() : conn.getInputStream();
            String raw = readAll(in);
            if (code < 200 || code >= 300) {
                String detail = raw.length() > 260 ? raw.substring(0, 260) : raw;
                return new LlmResponse(false, code, "", "", null, "请求失败: HTTP " + code + " " + detail);
            }

            JSONObject root = new JSONObject(raw);
            JSONArray choices = root.optJSONArray("choices");
            if (choices == null || choices.length() == 0) {
                return new LlmResponse(false, code, "", "", null, "AI返回空内容");
            }
            JSONObject msg = choices.getJSONObject(0).optJSONObject("message");
            if (msg == null) {
                return new LlmResponse(false, code, "", "", null, "AI返回空内容");
            }
            String content = msg.isNull("content") ? "" : msg.optString("content", "");
            String reasoning = msg.isNull("reasoning_content") ? "" : msg.optString("reasoning_content", "");
            JSONArray toolCalls = msg.optJSONArray("tool_calls");
            if (content.trim().length() == 0 && reasoning.trim().length() == 0
                    && (toolCalls == null || toolCalls.length() == 0)) {
                return new LlmResponse(false, code, "", "", null, "AI返回空内容");
            }
            return new LlmResponse(true, code, content, reasoning, toolCalls, "");
        } catch (Exception e) {
            return new LlmResponse(false, 0, "", "", null, "请求失败: " + e.getMessage());
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private static String readAll(InputStream in) throws Exception {
        if (in == null) return "";
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[4096];
        int n;
        while ((n = in.read(buf)) != -1) out.write(buf, 0, n);
        in.close();
        return new String(out.toByteArray(), UTF8);
    }
}
