package com.helper.app.core.llm;

import com.helper.app.Upstream;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.Charset;
import java.util.HashMap;
import java.util.Iterator;
import java.util.Map;

/**
 * Operit 原生 Function Calling + 真 SSE 流式大模型通信引擎（OpenAI 兼容协议）。
 * 支持：
 * 1. 标准 tools JSON Schema + tool_calls 多轮协议（含流式 tool_calls 分片拼接）
 * 2. 真 SSE 逐字流式（实时回调 onDelta / onThink）
 * 3. 上游不支持 tools 参数（400/422）时自动剥离降级重试
 */
public final class OperitLlmClient {
    private static final java.util.concurrent.ConcurrentHashMap<Long, HttpURLConnection> ACTIVE_CONNS =
            new java.util.concurrent.ConcurrentHashMap<Long, HttpURLConnection>();

    public static void abortThreadConnection(long threadId) {
        HttpURLConnection c = ACTIVE_CONNS.remove(Long.valueOf(threadId));
        if (c != null) {
            try { c.disconnect(); } catch (Throwable ignored) {}
        }
    }
    private static final Charset UTF8 = Charset.forName("UTF-8");

    public interface StreamCallback {
        void onDelta(String text);
        void onThink(String text);
    }

    public static final class LlmResponse {
        public final boolean ok;
        public final int httpCode;
        public final String content;
        public final String reasoning;
        public final JSONArray toolCalls;
        public final String error;
        public int promptTokens;
        public int completionTokens;
        public int totalTokens;
        public boolean usageExact;

        public LlmResponse withUsage(int p, int c, int t, boolean exact) {
            this.promptTokens = Math.max(0, p);
            this.completionTokens = Math.max(0, c);
            this.totalTokens = t > 0 ? t : (this.promptTokens + this.completionTokens);
            this.usageExact = exact && (this.promptTokens > 0 || this.completionTokens > 0 || this.totalTokens > 0);
            return this;
        }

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
        return chatWithTools(baseUrl, apiKey, model, messages, openAiTools, reasoningEffort, null);
    }

    private static boolean isTransientFailure(LlmResponse res) {
        if (res == null || res.ok) return false;
        if (res.httpCode == 429 || res.httpCode == 408 || res.httpCode >= 500) return true;
        if (res.httpCode == 0 && res.error != null) {
            String e = res.error.toLowerCase();
            return e.indexOf("unable to resolve host") >= 0
                    || e.indexOf("no address associated") >= 0
                    || e.indexOf("timeout") >= 0
                    || e.indexOf("timed out") >= 0
                    || e.indexOf("connection reset") >= 0
                    || e.indexOf("failed to connect") >= 0
                    || e.indexOf("eof") >= 0
                    || e.indexOf("ssl") >= 0
                    || e.indexOf("socket") >= 0
                    || e.indexOf("broken pipe") >= 0;
        }
        return false;
    }

    public static LlmResponse chatWithTools(
            String baseUrl, String apiKey, String model,
            JSONArray messages, JSONArray openAiTools, String reasoningEffort, StreamCallback cb) {
        int maxAttempts = 3;
        long[] waits = new long[] { 1000L, 2200L };
        LlmResponse res = null;
        for (int attempt = 1; attempt <= maxAttempts; attempt++) {
            final boolean[] emitted = new boolean[] { false };
            StreamCallback guardedCb = cb == null ? null : new StreamCallback() {
                public void onThink(String chunk) { emitted[0] = true; cb.onThink(chunk); }
                public void onDelta(String chunk) { emitted[0] = true; cb.onDelta(chunk); }
            };
            res = guardedCb != null
                    ? sendStream(baseUrl, apiKey, model, messages, openAiTools, reasoningEffort, guardedCb)
                    : sendOnce(baseUrl, apiKey, model, messages, openAiTools, reasoningEffort);
            if (res.ok) return res;
            if (!res.ok && openAiTools != null && openAiTools.length() > 0
                    && (res.httpCode == 400 || res.httpCode == 422)) {
                LlmResponse fallback = guardedCb != null
                        ? sendStream(baseUrl, apiKey, model, messages, null, reasoningEffort, guardedCb)
                        : sendOnce(baseUrl, apiKey, model, messages, null, reasoningEffort);
                if (fallback.ok) return fallback;
                return res;
            }
            if (attempt < maxAttempts && !emitted[0] && isTransientFailure(res)) {
                try { Thread.sleep(waits[attempt - 1]); } catch (InterruptedException ignored) { break; }
                continue;
            }
            break;
        }
        return res;
    }

    private static LlmResponse sendStream(
            String baseUrl, String apiKey, String model,
            JSONArray messages, JSONArray openAiTools, String reasoningEffort, StreamCallback cb) {
        HttpURLConnection conn = null;
        try {
            JSONObject req = new JSONObject();
            req.put("model", model);
            req.put("stream", true);
            try { req.put("stream_options", new JSONObject().put("include_usage", true)); } catch (Exception ignored) {}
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
            ACTIVE_CONNS.put(Long.valueOf(Thread.currentThread().getId()), conn);
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(25000);
            conn.setReadTimeout(150000);
            conn.setDoOutput(true);
            conn.setRequestProperty("Content-Type", "application/json; charset=utf-8");
            conn.setRequestProperty("Accept", "text/event-stream");
            if (apiKey != null && apiKey.length() > 0) {
                conn.setRequestProperty("Authorization", "Bearer " + apiKey);
            }
            OutputStream os = conn.getOutputStream();
            try { os.write(req.toString().getBytes(UTF8)); } finally { os.close(); }

            int code = conn.getResponseCode();
            if (code < 200 || code >= 300) {
                String raw = readAll(conn.getErrorStream());
                String detail = raw.length() > 260 ? raw.substring(0, 260) : raw;
                return new LlmResponse(false, code, "", "", null, "请求失败: HTTP " + code + " " + detail);
            }

            String ctype = conn.getContentType();
            if (ctype != null && ctype.toLowerCase().indexOf("application/json") >= 0) {
                // 上游无视 stream:true 直接返回了完整 JSON
                String raw = readAll(conn.getInputStream());
                LlmResponse parsed = parseNonStreamJson(code, raw);
                if (parsed.ok && cb != null) {
                    if (parsed.reasoning.length() > 0) cb.onThink(parsed.reasoning);
                    if (parsed.content.length() > 0) cb.onDelta(parsed.content);
                }
                return parsed;
            }

            StringBuilder contentBuf = new StringBuilder();
            StringBuilder reasonBuf = new StringBuilder();
            Map<Integer, StringBuilder> tcIds = new HashMap<Integer, StringBuilder>();
            Map<Integer, StringBuilder> tcNames = new HashMap<Integer, StringBuilder>();
            Map<Integer, StringBuilder> tcArgs = new HashMap<Integer, StringBuilder>();
            int maxTcIdx = -1;
            int uPrompt = 0, uComp = 0, uTotal = 0;
            boolean uExact = false;

            BufferedReader br = new BufferedReader(new InputStreamReader(conn.getInputStream(), UTF8));
            String line;
            while ((line = br.readLine()) != null) {
                String trimmed = line.trim();
                if (!trimmed.startsWith("data:")) continue;
                String data = trimmed.substring(5).trim();
                if (data.length() == 0 || "[DONE]".equals(data)) continue;
                try {
                    JSONObject chunk = new JSONObject(data);
                    JSONObject uObj = chunk.optJSONObject("usage");
                    if (uObj == null) uObj = chunk.optJSONObject("usageMetadata");
                    if (uObj != null) {
                        int pt = uObj.optInt("prompt_tokens", uObj.optInt("input_tokens", uObj.optInt("promptTokenCount", 0)));
                        int ct = uObj.optInt("completion_tokens", uObj.optInt("output_tokens", uObj.optInt("candidatesTokenCount", 0)));
                        int tt = uObj.optInt("total_tokens", uObj.optInt("totalTokenCount", 0));
                        if (pt > 0) uPrompt = pt;
                        if (ct > 0) uComp = ct;
                        if (tt > 0) uTotal = tt;
                        if (pt > 0 || ct > 0 || tt > 0) uExact = true;
                    }
                    JSONArray choices = chunk.optJSONArray("choices");
                    if (choices == null || choices.length() == 0) continue;
                    JSONObject delta = choices.getJSONObject(0).optJSONObject("delta");
                    if (delta == null) continue;

                    if (!delta.isNull("reasoning_content")) {
                        String rc = delta.optString("reasoning_content", "");
                        if (rc.length() > 0) {
                            reasonBuf.append(rc);
                            if (cb != null) cb.onThink(rc);
                        }
                    }
                    if (!delta.isNull("content")) {
                        String ct = delta.optString("content", "");
                        if (ct.length() > 0) {
                            contentBuf.append(ct);
                            if (cb != null) cb.onDelta(ct);
                        }
                    }
                    JSONArray tcs = delta.optJSONArray("tool_calls");
                    if (tcs != null) {
                        for (int i = 0; i < tcs.length(); i++) {
                            JSONObject tc = tcs.optJSONObject(i);
                            if (tc == null) continue;
                            int idx = tc.optInt("index", i);
                            if (idx > maxTcIdx) maxTcIdx = idx;
                            if (!tcIds.containsKey(idx)) tcIds.put(idx, new StringBuilder());
                            if (!tcNames.containsKey(idx)) tcNames.put(idx, new StringBuilder());
                            if (!tcArgs.containsKey(idx)) tcArgs.put(idx, new StringBuilder());
                            String idPart = tc.isNull("id") ? "" : tc.optString("id", "");
                            if (idPart.length() > 0 && !"null".equals(idPart)) tcIds.get(idx).append(idPart);
                            JSONObject fn = tc.optJSONObject("function");
                            if (fn != null) {
                                String np = fn.isNull("name") ? "" : fn.optString("name", "");
                                if (np.length() > 0 && !"null".equals(np)) tcNames.get(idx).append(np);
                                String ap = fn.isNull("arguments") ? "" : fn.optString("arguments", "");
                                if (ap.length() > 0 && !"null".equals(ap)) tcArgs.get(idx).append(ap);
                            }
                        }
                    }
                } catch (Exception ignored) {}
            }
            br.close();

            JSONArray mergedCalls = null;
            if (maxTcIdx >= 0) {
                mergedCalls = new JSONArray();
                for (int i = 0; i <= maxTcIdx; i++) {
                    if (!tcNames.containsKey(i)) continue;
                    String fnName = tcNames.get(i).toString().trim();
                    if (fnName.length() == 0) continue;
                    String idVal = tcIds.containsKey(i) && tcIds.get(i).length() > 0
                            ? tcIds.get(i).toString() : ("call_" + i);
                    String argVal = tcArgs.containsKey(i) ? tcArgs.get(i).toString() : "{}";
                    JSONObject fnObj = new JSONObject().put("name", fnName).put("arguments", argVal);
                    mergedCalls.put(new JSONObject().put("id", idVal).put("type", "function").put("function", fnObj));
                }
            }

            if (contentBuf.length() == 0 && reasonBuf.length() == 0
                    && (mergedCalls == null || mergedCalls.length() == 0)) {
                return new LlmResponse(false, code, "", "", null, "AI返回空内容");
            }
            return new LlmResponse(true, code, contentBuf.toString(), reasonBuf.toString(), mergedCalls, "").withUsage(uPrompt, uComp, uTotal, uExact);
        } catch (Exception e) {
            return new LlmResponse(false, 0, "", "", null, "请求失败: " + e.getMessage());
        } finally {
            ACTIVE_CONNS.remove(Long.valueOf(Thread.currentThread().getId()), conn);
            if (conn != null) conn.disconnect();
        }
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
            ACTIVE_CONNS.put(Long.valueOf(Thread.currentThread().getId()), conn);
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(25000);
            conn.setReadTimeout(150000);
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
            return parseNonStreamJson(code, raw);
        } catch (Exception e) {
            return new LlmResponse(false, 0, "", "", null, "请求失败: " + e.getMessage());
        } finally {
            ACTIVE_CONNS.remove(Long.valueOf(Thread.currentThread().getId()), conn);
            if (conn != null) conn.disconnect();
        }
    }

    private static LlmResponse parseNonStreamJson(int code, String raw) throws JSONException {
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
        int pt = 0, ct = 0, tt = 0;
        boolean exact = false;
        JSONObject uObj = root.optJSONObject("usage");
        if (uObj == null) uObj = root.optJSONObject("usageMetadata");
        if (uObj != null) {
            pt = uObj.optInt("prompt_tokens", uObj.optInt("input_tokens", uObj.optInt("promptTokenCount", 0)));
            ct = uObj.optInt("completion_tokens", uObj.optInt("output_tokens", uObj.optInt("candidatesTokenCount", 0)));
            tt = uObj.optInt("total_tokens", uObj.optInt("totalTokenCount", 0));
            exact = (pt > 0 || ct > 0 || tt > 0);
        }
        return new LlmResponse(true, code, content, reasoning, toolCalls, "").withUsage(pt, ct, tt, exact);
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
