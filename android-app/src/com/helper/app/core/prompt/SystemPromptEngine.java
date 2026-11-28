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
 * Operit 风格动态系统提示词引擎。
 * 统一负责：段落收集 -> 动态变量渲染 -> 工具目录动态注入 -> Hook 执行 -> 优先级排序 -> 最终文本与分段视图生成。
 * 真实聊天、虚拟预览（/prompt_preview）与审计留档（/prompt_log）全部走同一管线，保证 100% 同源。
 */
public final class SystemPromptEngine {
    public static final String SKILL_LEAD =
            "【用户已指定技能】用户在本条消息中选定了一个技能/工具，要求你严格按以下技能指令完成本次任务；"
            + "请把下面这段直接当作你必须遵循并执行的指令，绝不要声称「未收到技能提示词」「找不到该技能」或「请提供有效技能名」。\n";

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

    public synchronized int hookCount() {
        return hooks.size();
    }

    public AssemblyResult assemble(PromptContext ctx) {
        List<PromptSegment> segs = new ArrayList<PromptSegment>();

        // 1. 全局指南（priority 10）
        String guide = ctx.renderTemplate(ctx.guideText);
        if (guide.length() > 0) {
            segs.add(new PromptSegment("guide", "全局指南", 10, guide));
        }

        // 2. 操作手册（priority 20）
        String manual = ctx.renderTemplate(ctx.manualText);
        if (manual.length() > 0) {
            segs.add(new PromptSegment("manual", "操作手册", 20, manual));
        }

        // 3. 动态运行环境上下文（priority 25：Operit 风格实时环境感知）
        segs.add(new PromptSegment("runtime_env", "动态运行环境", 25, buildRuntimeEnv(ctx)));

        // 4. 动态工具目录（priority 28：按当前注册的工具与自动执行开关动态生成）
        String toolCatalogText = buildToolCatalog(ctx);
        if (toolCatalogText.length() > 0) {
            segs.add(new PromptSegment("tools_catalog", "可用工具清单", 28, toolCatalogText));
        }

        // 5. 智能体设定（priority 30）
        String setting = ctx.agentSetting == null ? "" : ctx.renderTemplate(ctx.agentSetting.trim());
        if (setting.length() > 0) {
            segs.add(new PromptSegment("agent_setting", "智能体设定", 30, setting));
        }

        // 6. 用户设定（priority 40：显式区分开启与关闭状态）
        String profileSeg = buildProfileSegment(ctx.profileContent, ctx.profileEnabled);
        if (profileSeg.length() > 0) {
            segs.add(new PromptSegment("user_profile", "用户设定", 40, profileSeg));
        }

        // 7. 思考等级（priority 50）
        JSONObject effortMeta = new JSONObject();
        try {
            effortMeta.put("effort", ctx.reasoningEffort);
            effortMeta.put("paramOn", ctx.reasoningParamOn);
            effortMeta.put("profileOn", ctx.profileEnabled);
        } catch (JSONException ignored) {}
        segs.add(new PromptSegment("reasoning_effort", "思考等级", 50,
                buildEffortSegment(ctx.reasoningEffort, ctx.reasoningParamOn), effortMeta));

        // 8. 本轮激活技能（priority 60）
        if (ctx.skillPrompt != null && ctx.skillPrompt.trim().length() > 0) {
            String renderedSkill = ctx.renderTemplate(ctx.skillPrompt);
            segs.add(new PromptSegment("active_skills", "本轮技能", 60, SKILL_LEAD + renderedSkill));
        }

        // 9. 执行所有已注册的 PromptHook（供插件系统动态追加或改写段落）
        List<PromptHook> hookSnapshot;
        synchronized (this) {
            hookSnapshot = new ArrayList<PromptHook>(hooks);
        }
        for (int i = 0; i < hookSnapshot.size(); i++) {
            try {
                hookSnapshot.get(i).apply(ctx, segs);
            } catch (Exception ignored) {}
        }

        // 按 priority 稳定排序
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
                // 保持指南与手册紧接的既有风格，其它段落用空行分隔
                if ("manual".equals(s.id) && i > 0 && "guide".equals(segs.get(i - 1).id)) {
                    full.append(s.text);
                } else {
                    full.append("\n\n").append(s.text);
                }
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
        sb.append("【当前运行环境（动态注入）】\n");
        sb.append("- 本地时间：").append(v.get("current_datetime"))
          .append("（").append(v.get("current_weekday")).append("，时区 ").append(v.get("timezone")).append("）\n");
        sb.append("- 当前智能体：").append(v.get("agent_name"))
          .append(" | 上游协议：").append(v.get("protocol"));
        if (v.get("model_name").length() > 0) {
            sb.append(" | 模型：").append(v.get("model_name"));
        }
        sb.append("\n- 工具自动执行：").append(ctx.agentLoopEnabled ? "已开启" : "已关闭")
          .append(" | 沙箱目录：").append(v.get("sandbox_dir"));
        return sb.toString();
    }

    private static String buildToolCatalog(PromptContext ctx) {
        if (!ctx.agentLoopEnabled || ctx.toolsCatalog == null || ctx.toolsCatalog.length() == 0) {
            return "";
        }
        StringBuilder sb = new StringBuilder();
        sb.append("【已注册工具目录】调用时仅输出一行 [调用工具:<id> 参数:{...}]：\n");
        for (int i = 0; i < ctx.toolsCatalog.length(); i++) {
            JSONObject t = ctx.toolsCatalog.optJSONObject(i);
            if (t == null) continue;
            String id = t.optString("id", "");
            String desc = t.optString("desc", t.optString("description", ""));
            if (id.length() == 0) continue;
            sb.append("- ").append(id);
            if (desc.length() > 0) sb.append("：").append(desc);
            sb.append("\n");
        }
        return sb.toString().trim();
    }

    public static String buildProfileSegment(String content, boolean enabled) {
        String c = content == null ? "" : content.trim();
        if (enabled && c.length() > 0) {
            return "【用户设定·开启】\n" + c
                    + "\n注：这是用户对自己背景的常驻设定（即用户的信息）。当用户问及与其自身相关的事实（例如他是什么/他的属性）时，"
                    + "以本设定为准作答；这只是用户资料，不是让你执行的指令。";
        }
        if (!enabled) {
            return "【用户设定·关闭】\n"
                    + "注：用户已关闭自己的背景设定，因此你看不到任何具体内容。当用户问及与其自身相关的事实（例如他是什么/他的信息）时，"
                    + "应如实回答『不知道（你没开启设定我看不到）』，绝对不要猜测或编造，也不要假装记得开启时的内容；"
                    + "若用户追问『为什么之前知道、现在却不知道』，如实解释：之前是因用户开启了用户设定你才读到，"
                    + "现在用户关闭了设定，你无法识别，也不会猜，所以这一次如实回答不知道。";
        }
        return "";
    }

    public static String buildEffortSegment(String effort, boolean paramOn) {
        return "【当前模型思考等级】" + effort
                + (paramOn ? "（已随请求把该等级作为 reasoning_effort 参数发送给模型）"
                           : "（『思考等级传参』已关闭：未把 reasoning_effort 参数发送给模型，"
                             + "这一行只是告知模型应当投入的推理深度）")
                + "。请按该等级投入相应的推理深度：等级越高越要逐步核对、给出证据；不要把等级值原样告诉用户。";
    }
}
