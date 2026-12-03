package com.helper.app.core.agent;

import com.helper.app.core.llm.OperitLlmClient;
import com.helper.app.core.log.AppLogger;
import com.helper.app.core.tool.ToolCallParser;
import com.helper.app.core.tool.ToolOutputGuard;
import com.helper.app.core.tool.ToolRegistry;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.List;

/**
 * Operit v1.2.5 原生 Function Calling + 结构化步骤流式执行器：
 * - 推送结构化 onToolEvent(stepId, tool, label, detail, state, elapsedMs, summary)，
 *   前端渲染持久化执行时间轴，绝不被后续思考事件覆盖。
 * - 收紧上限至 5 轮 + 智能防空转，彻底杜绝无意义的“推理1到6”。
 */
public final class OperitAgentExecutor {
    public static final int MAX_ROUNDS = 5;
    public static final int MAX_RETRY = 3;

    public interface EventSink {
        void onStatus(String message);
        void onThink(String chunk);
        void onDelta(String chunk);
        void onToolEvent(JSONObject toolEvent);
    }

    private final ToolRegistry registry;
    public volatile int lastPromptTokens = 0;
    public volatile int lastCompletionTokens = 0;
    public volatile int lastTotalTokens = 0;
    public volatile boolean lastUsageExact = false;
    private final ToolOutputGuard outputGuard;
    private final AppLogger logger;

    public OperitAgentExecutor(ToolRegistry registry, ToolOutputGuard outputGuard, AppLogger logger) {
        this.registry = registry;
        this.outputGuard = outputGuard;
        this.logger = logger;
    }

    public String runOpenAiNative(
            String baseUrl, String apiKey, String model,
            String systemPrompt, JSONArray cleanHistory,
            String userPrompt, JSONArray images,
            String reasoningEffort, boolean enableTools,
            JSONArray traceOut) {
        return runOpenAiNative(baseUrl, apiKey, model, systemPrompt, cleanHistory,
                userPrompt, images, reasoningEffort, enableTools, traceOut, null);
    }

    public String runOpenAiNative(
            String baseUrl, String apiKey, String model,
            String systemPrompt, JSONArray cleanHistory,
            String userPrompt, JSONArray images,
            String reasoningEffort, boolean enableTools,
            JSONArray traceOut, final EventSink sink) {

        JSONArray messages = new JSONArray();
        try {
            if (systemPrompt != null && systemPrompt.trim().length() > 0) {
                messages.put(new JSONObject().put("role", "system").put("content", systemPrompt));
            }
            if (cleanHistory != null) {
                for (int i = 0; i < cleanHistory.length(); i++) {
                    Object o = cleanHistory.opt(i);
                    if (o != null) messages.put(o);
                }
            }
            messages.put(buildUserMessage(userPrompt, images));
        } catch (JSONException ignored) {}

        this.lastPromptTokens = 0; this.lastCompletionTokens = 0; this.lastTotalTokens = 0; this.lastUsageExact = false;
        JSONArray openAiTools = (enableTools && registry != null)
                ? OperitLlmClient.buildOpenAiTools(registry.listJson())
                : null;

        String lastSig = "";
        int repeatCount = 0;
        int stepSeq = 0;

        for (int round = 0; round < MAX_ROUNDS; round++) {
            if (sink != null && round == 0) {
                sink.onStatus("正在连接…");
            }
            OperitLlmClient.StreamCallback streamCb = sink == null ? null : new OperitLlmClient.StreamCallback() {
                public void onDelta(String text) { sink.onDelta(text); }
                public void onThink(String text) { sink.onThink(text); }
            };

            // 最后一轮强制不再传 tools，确保模型直接总结交付，不出现无意义空转
            JSONArray roundTools = (round == MAX_ROUNDS - 1) ? null : openAiTools;
            OperitLlmClient.LlmResponse resp = callWithRetry(
                    baseUrl, apiKey, model, messages, roundTools, reasoningEffort, round + 1, streamCb, sink);
            if (!resp.ok) {
                return resp.error.length() > 0 ? resp.error : "请求失败: 上游无响应";
            }
            if (resp.usageExact) {
                this.lastPromptTokens += resp.promptTokens;
                this.lastCompletionTokens += resp.completionTokens;
                this.lastTotalTokens += resp.totalTokens;
                this.lastUsageExact = true;
            }

            if (resp.hasToolCalls() && registry != null) {
                try {
                    JSONObject assistantMsg = new JSONObject();
                    assistantMsg.put("role", "assistant");
                    assistantMsg.put("content", resp.content.length() > 0 ? resp.content : JSONObject.NULL);
                    assistantMsg.put("tool_calls", resp.toolCalls);
                    messages.put(assistantMsg);
                } catch (JSONException ignored) {}

                for (int i = 0; i < resp.toolCalls.length(); i++) {
                    JSONObject tc = resp.toolCalls.optJSONObject(i);
                    if (tc == null) continue;
                    String tcId = tc.optString("id", "call_" + round + "_" + i);
                    JSONObject fn = tc.optJSONObject("function");
                    String rawName = fn == null ? "" : fn.optString("name", "");
                    String rawArgs = fn == null ? "{}" : fn.optString("arguments", "{}");
                    String toolId = ToolCallParser.normalizeId(rawName, registry.listJson());

                    JSONObject argsObj;
                    try {
                        argsObj = new JSONObject(rawArgs.trim().length() == 0 ? "{}" : rawArgs);
                    } catch (Exception e) {
                        argsObj = new JSONObject();
                    }

                    if ("reply".equalsIgnoreCase(rawName)) {
                        String direct = argsObj.optString("content",
                                argsObj.optString("text", argsObj.optString("message", argsObj.optString("reply", ""))));
                        if (direct.trim().length() > 0) {
                            String out = direct;
                            if (resp.reasoning != null && resp.reasoning.trim().length() > 0) {
                                out = "<think>" + resp.reasoning.trim() + "</think>\n" + direct;
                            }
                            if (sink != null) sink.onDelta(direct);
                            return out;
                        }
                    }

                    String stepId = "s_" + (++stepSeq);
                    String label = friendlyToolName(toolId);
                    String detail = extractArgBrief(toolId, argsObj);
                    emitTool(sink, stepId, toolId, label, detail, "running", 0, "");

                    String sig = toolId + ":" + argsObj.toString();
                    JSONObject result;
                    long t0 = System.currentTimeMillis();
                    if (sig.equals(lastSig) && ++repeatCount >= 1) {
                        result = makeErr("已执行过相同查询，请直接基于已有结果回答用户");
                    } else {
                        if (!sig.equals(lastSig)) { lastSig = sig; repeatCount = 0; }
                        result = registry.execute(toolId, argsObj);
                    }
                    long elapsed = System.currentTimeMillis() - t0;

                    boolean ok = result.optBoolean("ok", !result.has("error"));
                    String summary = summarizeToolResult(toolId, result, ok);
                    emitTool(sink, stepId, toolId, label, detail, ok ? "done" : "error", elapsed, summary);

                    if (traceOut != null) {
                        recordTrace(traceOut, round + 1, toolId, rawName, "native", argsObj, result, elapsed);
                    }
                    String guarded = outputGuard != null ? outputGuard.guard(toolId, result) : result.toString();
                    try {
                        messages.put(new JSONObject()
                                .put("role", "tool")
                                .put("tool_call_id", tcId)
                                .put("name", toolId)
                                .put("content", guarded));
                    } catch (JSONException ignored) {}
                }
                if (sink != null) sink.onStatus("正在整理结果…");
                continue;
            }

            if (enableTools && roundTools != null && registry != null) {
                List<ToolCallParser.ParsedCall> textCalls = ToolCallParser.parseAll(resp.content, registry.listJson());
                if (!textCalls.isEmpty()) {
                    try {
                        messages.put(new JSONObject().put("role", "assistant").put("content", resp.content));
                    } catch (JSONException ignored) {}
                    StringBuilder fb = new StringBuilder();
                    for (int ci = 0; ci < textCalls.size(); ci++) {
                        ToolCallParser.ParsedCall c = textCalls.get(ci);
                        String stepId = "s_" + (++stepSeq);
                        String label = friendlyToolName(c.normalizedId);
                        String detail = extractArgBrief(c.normalizedId, c.args);
                        emitTool(sink, stepId, c.normalizedId, label, detail, "running", 0, "");

                        long t0 = System.currentTimeMillis();
                        JSONObject result = c.hasError()
                                ? makeErr(c.parseError)
                                : registry.execute(c.normalizedId, c.args);
                        long elapsed = System.currentTimeMillis() - t0;

                        boolean ok = result.optBoolean("ok", !result.has("error"));
                        emitTool(sink, stepId, c.normalizedId, label, detail, ok ? "done" : "error",
                                elapsed, summarizeToolResult(c.normalizedId, result, ok));
                        if (traceOut != null) {
                            recordTrace(traceOut, round + 1, c.normalizedId, c.rawId, c.format, c.args, result, elapsed);
                        }
                        String guarded = outputGuard != null ? outputGuard.guard(c.normalizedId, result) : result.toString();
                        fb.append("工具 ").append(c.normalizedId).append(" 返回结果：\n").append(guarded).append("\n\n");
                    }
                    fb.append("请根据以上工具结果直接给出清晰完整的回答。");
                    try {
                        messages.put(new JSONObject().put("role", "user").put("content", fb.toString()));
                    } catch (JSONException ignored) {}
                    if (sink != null) sink.onStatus("正在整理结果…");
                    continue;
                }
            }

            return sanitizeFinalAnswer(resp.formattedAnswer());
        }

        return "已完成多轮检索但模型未收敛结论，请换个更具体的问法再试。";
    }

    private static void emitTool(
            EventSink sink, String stepId, String toolId, String label,
            String detail, String state, long elapsedMs, String summary) {
        if (sink == null) return;
        JSONObject ev = new JSONObject();
        try {
            ev.put("id", stepId)
              .put("tool", toolId)
              .put("label", label)
              .put("detail", detail)
              .put("state", state)
              .put("elapsedMs", elapsedMs)
              .put("summary", summary);
            sink.onToolEvent(ev);
        } catch (JSONException ignored) {}
    }

    private static String extractArgBrief(String toolId, JSONObject args) {
        if (args == null) return "";
        String v = "";
        if ("search_web".equals(toolId) || "search_files".equals(toolId) || "search_memory".equals(toolId)) {
            v = args.optString("query", "");
        } else if ("fetch_web".equals(toolId)) {
            v = args.optString("url", "");
        } else if ("read_file".equals(toolId) || "write_file".equals(toolId)
                || "edit_file".equals(toolId) || "delete_file".equals(toolId)) {
            v = args.optString("path", "");
        } else if ("save_memory".equals(toolId)) {
            v = args.optString("title", "");
        }
        v = v.trim();
        return v.length() > 26 ? v.substring(0, 26) + "…" : v;
    }

    private static String summarizeToolResult(String toolId, JSONObject res, boolean ok) {
        if (!ok) {
            String err = res.optString("error", "执行失败");
            return err.length() > 30 ? err.substring(0, 30) + "…" : err;
        }
        if ("search_web".equals(toolId)) {
            JSONArray arr = res.optJSONArray("results");
            int cnt = arr == null ? 0 : arr.length();
            return cnt > 0 ? ("找到 " + cnt + " 条结果") : "未找到相关结果";
        }
        if ("list_files".equals(toolId)) {
            return "共 " + res.optInt("count", 0) + " 个文件";
        }
        if ("search_memory".equals(toolId)) {
            JSONArray arr = res.optJSONArray("memories");
            return "命中 " + (arr == null ? 0 : arr.length()) + " 条记忆";
        }
        if ("save_memory".equals(toolId)) return "已存入长期记忆";
        return "完成";
    }

    private static String friendlyToolName(String id) {
        if ("search_web".equals(id)) return "搜索网页";
        if ("fetch_web".equals(id)) return "读取网页";
        if ("read_file".equals(id)) return "读取文件";
        if ("write_file".equals(id)) return "写入文件";
        if ("edit_file".equals(id)) return "编辑文件";
        if ("delete_file".equals(id)) return "删除文件";
        if ("list_files".equals(id)) return "列出文件";
        if ("search_files".equals(id)) return "搜索文件";
        if ("save_memory".equals(id)) return "保存记忆";
        if ("search_memory".equals(id)) return "检索记忆";
        if ("now".equals(id)) return "获取时间";
        return id;
    }

    private OperitLlmClient.LlmResponse callWithRetry(
            String baseUrl, String apiKey, String model,
            JSONArray messages, JSONArray openAiTools, String reasoningEffort, int round,
            OperitLlmClient.StreamCallback streamCb, EventSink sink) {
        OperitLlmClient.LlmResponse last = null;
        for (int attempt = 1; attempt <= MAX_RETRY; attempt++) {
            last = OperitLlmClient.chatWithTools(baseUrl, apiKey, model, messages, openAiTools, reasoningEffort, streamCb);
            if (last.ok || !isRetryable(last)) return last;
            if (attempt < MAX_RETRY) {
                long backoff = (1L << (attempt - 1)) * 1000L;
                if (sink != null) sink.onStatus("网络波动，自动重试中…");
                if (logger != null) {
                    logger.warn("LLM", "Retryable error (round=" + round + ", attempt=" + attempt
                            + ", code=" + last.httpCode + "), backoff " + backoff + "ms");
                }
                try { Thread.sleep(backoff); } catch (InterruptedException ie) {
                    Thread.currentThread().interrupt();
                    return last;
                }
            }
        }
        return last;
    }

    private static boolean isRetryable(OperitLlmClient.LlmResponse r) {
        if (r == null) return true;
        int c = r.httpCode;
        if (c == 429 || c == 500 || c == 502 || c == 503 || c == 504) return true;
        String err = r.error.toLowerCase();
        return err.indexOf("timeout") >= 0 || err.indexOf("timed out") >= 0 || err.indexOf("reset") >= 0;
    }

    private static JSONObject buildUserMessage(String prompt, JSONArray images) throws JSONException {
        boolean hasImages = images != null && images.length() > 0;
        if (!hasImages) {
            return new JSONObject().put("role", "user").put("content", prompt);
        }
        JSONArray content = new JSONArray();
        content.put(new JSONObject().put("type", "text").put("text", prompt));
        for (int i = 0; i < images.length(); i++) {
            String du = images.optString(i, "");
            if (du.startsWith("data:")) {
                content.put(new JSONObject().put("type", "image_url")
                        .put("image_url", new JSONObject().put("url", du)));
            }
        }
        return new JSONObject().put("role", "user").put("content", content);
    }

    private static String sanitizeFinalAnswer(String text) {
        if (text == null) return "";
        return ToolCallParser.stripToolSyntax(text).trim();
    }

    private static JSONObject makeErr(String msg) {
        JSONObject o = new JSONObject();
        try { o.put("ok", false).put("error", msg); } catch (JSONException ignored) {}
        return o;
    }

    private static void recordTrace(
            JSONArray trace, int round, String toolId, String rawId,
            String format, JSONObject args, JSONObject result, long elapsedMs) {
        try {
            JSONObject rec = new JSONObject();
            rec.put("round", round);
            rec.put("tool", toolId);
            rec.put("rawId", rawId);
            rec.put("format", format);
            rec.put("args", args);
            rec.put("elapsedMs", elapsedMs);
            rec.put("ok", result.optBoolean("ok", !result.has("error")));
            rec.put("error", result.optString("error", ""));
            String full = result.toString();
            rec.put("result", full.length() > 3000 ? full.substring(0, 3000) + "…（已截断）" : full);
            trace.put(rec);
        } catch (JSONException ignored) {}
    }
}
