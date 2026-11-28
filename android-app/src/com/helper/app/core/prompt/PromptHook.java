package com.helper.app.core.prompt;

import java.util.List;

/**
 * Operit 风格 Prompt Hook 扩展点：允许插件或扩展模块在系统提示词组装过程中动态注入或修改段落。
 */
public interface PromptHook {
    String id();

    /**
     * 在标准段落组装完成后、最终拼接前调用，可向 segments 列表追加或替换段落。
     */
    void apply(PromptContext ctx, List<PromptSegment> segments);
}
