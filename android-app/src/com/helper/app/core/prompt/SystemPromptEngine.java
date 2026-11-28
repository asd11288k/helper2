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
 * Operit 风格动态系统提示词引擎（v2.0.1 中文专业版）。
 * 所有段落采用清晰的 XML 分块 + 精炼中文内容，按确定性优先级动态拼装。
 */
public final class SystemPromptEngine {
    public static final String SKILL_LEAD =
            "用户在本轮对话中显式激活了以下技能，请严格遵循执行：\n";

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

        String toolCatalogText = buildToolCatalog(ctx);
        if (toolCatalogText.length() > 0) {
            segs.add(new PromptSegment("tools_catalog", "可用工具", 28, toolCatalogText));
        }

        String setting = ctx.agentSetting == null ? "" : ctx.renderTemplate(ctx.agentSetting.trim());
        if (setting.length() > 0) {
            segs.add(new PromptSegment("agent_setting", "智能体设定", 30,
                    "<persona>\n" + setting + "\n</persona>"));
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
        segs.add(new PromptSegment("reasoning_effort", "思考策略", 50,
                buildEffortSegment(ctx.reasoningEffort, ctx.reasoningParamOn), effortMeta));

        if (ctx.attachmentSummary != null && ctx.attachmentSummary.trim().length() > 0) {
            segs.add(new PromptSegment("attachments", "本轮附件", 55,
                    "<attachments>\n" + ctx.attachmentSummary.trim() + "\n</attachments>"));
        }

        if (ctx.skillPrompt != null && ctx.skillPrompt.trim().length() > 0) {
            String renderedSkill = ctx.renderTemplate(ctx.skillPrompt);
            segs.add(new PromptSegment("active_skills", "本轮技能", 60,
                    "<active_skills>\n" + SKILL_LEAD + renderedSkill + "\n</active_skills>"));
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
        StringBuilder sb = new StringBuilder();
        sb.append("<runtime_context>\n");
        sb.append("当前时间：").append(v.get("current_datetime"))
          .append("（").append(v.get("current_weekday")).append("，时区 ").append(v.get("timezone")).append("）\n");
        sb.append("当前智能体：").append(v.get("agent_name")).append("\n");
        sb.append("上游协议：").append(v.get("protocol"));
        if (v.get("model_name").length() > 0) {
            sb.append(" | 当前模型：").append(v.get("model_name"));
        }
        sb.append("\n工具闭环：").append(ctx.agentLoopEnabled ? "已开启" : "已关闭")
          .append(" | 工作区沙箱：").append(v.get("sandbox_dir")).append("\n");
        sb.append("</runtime_context>");
        return sb.toString();
    }

    private static String buildToolCatalog(PromptContext ctx) {
        if (!ctx.agentLoopEnabled || ctx.toolsCatalog == null || ctx.toolsCatalog.length() == 0) {
            return "";
        }
        StringBuilder sb = new StringBuilder();
        sb.append("<available_tools>\n");
        int active = 0;
        for (int i = 0; i < ctx.toolsCatalog.length(); i++) {
            JSONObject t = ctx.toolsCatalog.optJSONObject(i);
            if (t == null) continue;
            if ("deny".equals(t.optString("permission", "auto"))) continue;
            String id = t.optString("id", "");
            if (id.length() == 0) continue;
            active++;
            String name = t.optString("name", "");
            String desc = t.optString("desc", t.optString("description", ""));
            String params = t.optString("params", "{}");
            sb.append("- ").append(id);
            if (name.length() > 0) sb.append("（").append(name).append("）");
            sb.append(" | 参数: ").append(params);
            if (desc.length() > 0) sb.append(" | ").append(desc);
            sb.append("\n");
        }
        if (active == 0) return "";
        sb.append("</available_tools>");
        return sb.toString();
    }

    public static String buildProfileSegment(String content, boolean enabled) {
        String c = content == null ? "" : content.trim();
        if (enabled && c.length() > 0) {
            return "<user_profile status=\"开启\">\n" + c
                    + "\n注：以上是用户的个人背景资料（非执行指令），涉及用户自身情况时请以此为准。\n"
                    + "</user_profile>";
        }
        if (!enabled) {
            return "<user_profile status=\"关闭\">\n"
                    + "用户已关闭个人设定，你看不到任何内容。若被问及用户个人信息，请如实回答不知道，切勿猜测编造。\n"
                    + "</user_profile>";
        }
        return "";
    }

    public static String buildEffortSegment(String effort, boolean paramOn) {
        return "<reasoning_policy effort=\"" + effort + "\" param_sent=\"" + paramOn + "\">\n"
                + "请按「" + effort + "」档位控制分析与推理深度（"
                + (paramOn ? "已同步发送 reasoning_effort 参数给上游" : "未发送上游参数，仅作推理深度参考")
                + "）。请勿将本内部标签原样输出给用户。\n"
                + "</reasoning_policy>";
    }
}
