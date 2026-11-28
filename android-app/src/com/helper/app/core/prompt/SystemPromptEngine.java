package com.helper.app.core.prompt;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;
import java.util.Map;

/**
 * Operit v3.0 极简无噪音动态系统提示词引擎。
 * - OpenAI 原生渠道走标准 Function Calling，不再在系统提示词中灌水冗长工具语法，把模型注意力 100% 留给对话本身；
 * - 仅对不支持原生 Function Calling 的协议（内置中转/Gemini/Anthropic）按需附加简洁的工具清单与调用提示；
 * - 全部使用自然、清晰的中文标题，彻底去除容易诱发模型乱吐标签的多层 XML 套壳。
 */
public final class SystemPromptEngine {
    public static final String SKILL_LEAD =
            "用户本轮已显式激活以下技能，请直接严格按要求执行：\n";

    public static final class AssemblyResult {
        public final String systemText;
        public final JSONArray segmentsJson;
        public final List<PromptSegment> segments;

        public AssemblyResult(String systemText, JSONArray segmentsJson, List<PromptSegment> segments) {
            this.systemText = systemText;
            this.segmentsJson = segmentsJson;
            this.segments = segments;
        }
    }

    private final List<PromptHook> hooks = new ArrayList<PromptHook>();

    public synchronized void registerHook(PromptHook hook) {
        if (hook == null) return;
        for (int i = 0; i < hooks.size(); i++) {
            if (hook.id().equals(hooks.get(i).id())) {
                hooks.set(i, hook);
                return;
            }
        }
        hooks.add(hook);
    }

    public synchronized void unregisterHook(String hookId) {
        if (hookId == null) return;
        for (int i = hooks.size() - 1; i >= 0; i--) {
            if (hookId.equals(hooks.get(i).id())) {
                hooks.remove(i);
            }
        }
    }

    public synchronized void clearHooksByPrefix(String prefix) {
        if (prefix == null) return;
        for (int i = hooks.size() - 1; i >= 0; i--) {
            String hid = hooks.get(i).id();
            if (hid != null && hid.startsWith(prefix)) {
                hooks.remove(i);
            }
        }
    }

    public synchronized int hookCount() {
        return hooks.size();
    }

    public AssemblyResult assemble(PromptContext ctx) {
        List<PromptSegment> segs = new ArrayList<PromptSegment>();

        String guide = ctx.renderTemplate(ctx.guideText);
        if (guide.length() > 0) {
            segs.add(new PromptSegment("guide", "全局指南", 10, guide));
        }

        String manual = ctx.renderTemplate(ctx.manualText);
        if (manual.length() > 0) {
            segs.add(new PromptSegment("manual", "内核能力", 20, manual));
        }

        segs.add(new PromptSegment("runtime_env", "运行环境", 25, buildRuntimeEnv(ctx)));

        // OpenAI 协议已通过原生 tools JSON Schema 传给模型，仅在非原生协议时注入文本工具目录
        if (!"openai".equals(ctx.protocol)) {
            String toolCatalogText = buildFallbackToolCatalog(ctx);
            if (toolCatalogText.length() > 0) {
                segs.add(new PromptSegment("tools_catalog", "可用工具", 28, toolCatalogText));
            }
        }

        String setting = ctx.agentSetting == null ? "" : ctx.renderTemplate(ctx.agentSetting.trim());
        if (setting.length() > 0) {
            segs.add(new PromptSegment("agent_setting", "智能体设定", 30, "【智能体人设】\n" + setting));
        }

        if (ctx.recalledMemories != null && ctx.recalledMemories.trim().length() > 0) {
            segs.add(new PromptSegment("long_term_memory", "长期记忆召回", 35,
                    "【相关长期记忆（自动召回）】\n" + ctx.recalledMemories.trim()));
        }

        String profileSeg = buildProfileSegment(ctx.profileContent, ctx.profileEnabled);
        if (profileSeg.length() > 0) {
            segs.add(new PromptSegment("user_profile", "用户设定", 40, profileSeg));
        }

        JSONObject effortMeta = new JSONObject();
        try {
            effortMeta.put("effort", ctx.reasoningEffort);
            effortMeta.put("paramOn", ctx.reasoningParamOn);
            effortMeta.put("profileOn", ctx.profileEnabled);
        } catch (JSONException ignored) {}
        if (ctx.reasoningParamOn) {
            segs.add(new PromptSegment("reasoning_effort", "思考策略", 50,
                    buildEffortSegment(ctx.reasoningEffort, true), effortMeta));
        }

        if (ctx.attachmentSummary != null && ctx.attachmentSummary.trim().length() > 0) {
            segs.add(new PromptSegment("attachments", "本轮附件", 55,
                    "【本轮附件】" + ctx.attachmentSummary.trim()));
        }

        if (ctx.skillPrompt != null && ctx.skillPrompt.trim().length() > 0) {
            String renderedSkill = ctx.renderTemplate(ctx.skillPrompt);
            segs.add(new PromptSegment("active_skills", "本轮技能", 60,
                    "【本轮激活技能】\n" + SKILL_LEAD + renderedSkill));
        }

        List<PromptHook> hookSnapshot;
        synchronized (this) {
            hookSnapshot = new ArrayList<PromptHook>(hooks);
        }
        for (int i = 0; i < hookSnapshot.size(); i++) {
            try {
                hookSnapshot.get(i).apply(ctx, segs);
            } catch (Exception ignored) {}
        }

        Collections.sort(segs, new Comparator<PromptSegment>() {
            public int compare(PromptSegment a, PromptSegment b) {
                return a.priority - b.priority;
            }
        });

        StringBuilder full = new StringBuilder();
        JSONArray segJson = new JSONArray();
        for (int i = 0; i < segs.size(); i++) {
            PromptSegment s = segs.get(i);
            if (s.text == null || s.text.length() == 0) continue;
            if (full.length() > 0) {
                full.append("\n\n").append(s.text);
            } else {
                full.append(s.text);
            }
            segJson.put(s.toJson());
        }

        return new AssemblyResult(full.toString(), segJson, segs);
    }

    private static String buildRuntimeEnv(PromptContext ctx) {
        Map<String, String> v = ctx.variables();
        return "【当前环境】时间：" + v.get("current_datetime")
                + "（" + v.get("current_weekday") + "，" + v.get("timezone") + "）"
                + "；沙箱目录：" + v.get("sandbox_dir")
                + ("openai".equals(ctx.protocol) && ctx.agentLoopEnabled
                        ? "；工具调用：已开启原生 Function Calling" : "");
    }

    private static String buildFallbackToolCatalog(PromptContext ctx) {
        if (!ctx.agentLoopEnabled || ctx.toolsCatalog == null || ctx.toolsCatalog.length() == 0) {
            return "";
        }
        StringBuilder sb = new StringBuilder();
        sb.append("【可用工具】需要时请仅输出一行 [调用工具:工具ID 参数:{...}]：\n");
        int active = 0;
        for (int i = 0; i < ctx.toolsCatalog.length(); i++) {
            JSONObject t = ctx.toolsCatalog.optJSONObject(i);
            if (t == null || "deny".equals(t.optString("permission", "auto"))) continue;
            String id = t.optString("id", "");
            if (id.length() == 0) continue;
            active++;
            sb.append("- ").append(id).append("（").append(t.optString("name", id)).append("）")
              .append(" 参数:").append(t.optString("params", "{}"))
              .append(" — ").append(t.optString("desc", "")).append("\n");
        }
        return active == 0 ? "" : sb.toString().trim();
    }

    public static String buildProfileSegment(String content, boolean enabled) {
        String c = content == null ? "" : content.trim();
        if (enabled && c.length() > 0) {
            return "【用户背景】\n" + c;
        }
        if (!enabled) {
            return "【用户背景】用户已关闭个人设定；如被问及用户个人信息，请如实说明未开启设定，切勿猜测。";
        }
        return "";
    }

    public static String buildEffortSegment(String effort, boolean paramOn) {
        return "【推理深度】当前设定为 " + effort + "（已随请求发送）。";
    }
}
