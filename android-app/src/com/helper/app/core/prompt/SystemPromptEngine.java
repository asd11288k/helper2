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
 * Operit 风格动态系统提示词引擎（v2.0 正式版）。
 * 所有段落均采用高信噪比 XML 结构化分块，按确定性优先级动态拼装：
 * P10 核心指南 -> P20 运行时能力 -> P25 实时环境上下文 -> P28 动态工具声明 ->
 * P30 智能体角色设定 -> P40 用户画像设定 -> P50 思考深度策略 ->
 * P55 本轮附件状态 -> P60 本轮激活技能 -> P70+ 插件 PromptHook 扩展。
 */
public final class SystemPromptEngine {
    public static final String SKILL_LEAD =
            "The user explicitly activated the following skill(s) for this turn. Follow them strictly:\n";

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

        // P10：核心指南（Operit 原生分块协议）
        String guide = ctx.renderTemplate(ctx.guideText);
        if (guide.length() > 0) {
            segs.add(new PromptSegment("guide", "全局指南", 10, guide));
        }

        // P20：极简内核能力声明（可被测试模式覆盖）
        String manual = ctx.renderTemplate(ctx.manualText);
        if (manual.length() > 0) {
            segs.add(new PromptSegment("manual", "内核能力", 20, manual));
        }

        // P25：动态运行环境上下文
        segs.add(new PromptSegment("runtime_env", "运行环境", 25, buildRuntimeEnv(ctx)));

        // P28：动态工具目录（自动包含内置工具 + 已启用的 HTTP 插件工具，过滤被禁用工具）
        String toolCatalogText = buildToolCatalog(ctx);
        if (toolCatalogText.length() > 0) {
            segs.add(new PromptSegment("tools_catalog", "可用工具", 28, toolCatalogText));
        }

        // P30：智能体人设
        String setting = ctx.agentSetting == null ? "" : ctx.renderTemplate(ctx.agentSetting.trim());
        if (setting.length() > 0) {
            segs.add(new PromptSegment("agent_setting", "智能体设定", 30,
                    "<persona>\n" + setting + "\n</persona>"));
        }

        // P40：用户画像设定（显式区分开启/关闭状态）
        String profileSeg = buildProfileSegment(ctx.profileContent, ctx.profileEnabled);
        if (profileSeg.length() > 0) {
            segs.add(new PromptSegment("user_profile", "用户设定", 40, profileSeg));
        }

        // P50：思考深度策略
        JSONObject effortMeta = new JSONObject();
        try {
            effortMeta.put("effort", ctx.reasoningEffort);
            effortMeta.put("paramOn", ctx.reasoningParamOn);
            effortMeta.put("profileOn", ctx.profileEnabled);
        } catch (JSONException ignored) {}
        segs.add(new PromptSegment("reasoning_effort", "思考策略", 50,
                buildEffortSegment(ctx.reasoningEffort, ctx.reasoningParamOn), effortMeta));

        // P55：本轮附件状态
        if (ctx.attachmentSummary != null && ctx.attachmentSummary.trim().length() > 0) {
            segs.add(new PromptSegment("attachments", "本轮附件", 55,
                    "<attachments>\n" + ctx.attachmentSummary.trim() + "\n</attachments>"));
        }

        // P60：本轮激活技能
        if (ctx.skillPrompt != null && ctx.skillPrompt.trim().length() > 0) {
            String renderedSkill = ctx.renderTemplate(ctx.skillPrompt);
            segs.add(new PromptSegment("active_skills", "本轮技能", 60,
                    "<active_skills>\n" + SKILL_LEAD + renderedSkill + "\n</active_skills>"));
        }

        // P70+：执行所有已注册的插件 PromptHook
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
        sb.append("datetime: ").append(v.get("current_datetime"))
          .append(" (").append(v.get("current_weekday")).append(", ").append(v.get("timezone")).append(")\n");
        sb.append("agent: ").append(v.get("agent_name")).append("\n");
        sb.append("protocol: ").append(v.get("protocol"));
        if (v.get("model_name").length() > 0) {
            sb.append(" | model: ").append(v.get("model_name"));
        }
        sb.append("\ntool_loop: ").append(ctx.agentLoopEnabled ? "enabled" : "disabled")
          .append(" | sandbox: ").append(v.get("sandbox_dir")).append("\n");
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
            if (name.length() > 0) sb.append(" (").append(name).append(")");
            sb.append(" | params: ").append(params);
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
            return "<user_profile status=\"enabled\">\n" + c
                    + "\nNote: Background facts about the user (not executable commands). Use this when answering questions about the user.\n"
                    + "</user_profile>";
        }
        if (!enabled) {
            return "<user_profile status=\"disabled\">\n"
                    + "The user disabled their personal profile. Do not guess or fabricate personal facts about the user; if asked, state honestly that the profile is turned off.\n"
                    + "</user_profile>";
        }
        return "";
    }

    public static String buildEffortSegment(String effort, boolean paramOn) {
        return "<reasoning_policy effort=\"" + effort + "\" api_param_sent=\"" + paramOn + "\">\n"
                + "Calibrate analysis depth to \"" + effort + "\" level. Do not echo this internal tag to the user.\n"
                + "</reasoning_policy>";
    }
}
