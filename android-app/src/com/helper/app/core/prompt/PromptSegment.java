package com.helper.app.core.prompt;

import org.json.JSONException;
import org.json.JSONObject;

import java.util.Iterator;

/**
 * 动态系统提示词的单个结构化段落（对标 Operit 的模块化提示词段设计）。
 */
public final class PromptSegment {
    public final String id;
    public final String title;
    public final int priority;
    public final String text;
    public final JSONObject meta;

    public PromptSegment(String id, String title, int priority, String text) {
        this(id, title, priority, text, null);
    }

    public PromptSegment(String id, String title, int priority, String text, JSONObject meta) {
        this.id = id == null ? "" : id;
        this.title = title == null ? "" : title;
        this.priority = priority;
        this.text = text == null ? "" : text;
        this.meta = meta;
    }

    public JSONObject toJson() {
        JSONObject o = new JSONObject();
        try {
            o.put("id", id);
            o.put("title", title);
            o.put("priority", priority);
            o.put("text", text);
            if (meta != null) {
                Iterator<String> it = meta.keys();
                while (it.hasNext()) {
                    String k = it.next();
                    o.put(k, meta.opt(k));
                }
            }
        } catch (JSONException ignored) {}
        return o;
    }
}
