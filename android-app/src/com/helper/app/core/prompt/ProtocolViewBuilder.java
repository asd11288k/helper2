package com.helper.app.core.prompt;

import com.helper.app.Core;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * 将动态组装后的系统提示词 + 对话历史 + 本轮消息，按不同上游协议（openai/core/gemini/anthropic）
 * 还原成上游实际收到的标准消息序列视图。
 */
public final class ProtocolViewBuilder {
    private ProtocolViewBuilder() {}

    public static JSONArray buildMessagesView(String protocol, String systemText, JSONArray hist, String prompt) {
        JSONArray msgs = new JSONArray();
        try {
            boolean hasSys = systemText != null && systemText.trim().length() > 0;
            if (hasSys) {
                if ("openai".equals(protocol) || "anthropic".equals(protocol)) {
                    msgs.put(new JSONObject().put("role", "system").put("content", systemText).put("shell", true));
                } else if ("core".equals(protocol)) {
                    msgs.put(new JSONObject().put("role", "user")
                            .put("content", Core.SETTING_WRAPPER + systemText).put("shell", true));
                    msgs.put(new JSONObject().put("role", "assistant")
                            .put("content", Core.SETTING_ACK).put("shell", true));
                } else if ("gemini".equals(protocol)) {
                    msgs.put(new JSONObject().put("role", "user").put("content", systemText).put("shell", true));
                    msgs.put(new JSONObject().put("role", "model")
                            .put("content", "好的，我会按以上要求执行。").put("shell", true));
                }
            }
            if (hist != null) {
                for (int i = 0; i < hist.length(); i++) {
                    Object o = hist.opt(i);
                    if (o != null) msgs.put(o);
                }
            }
            msgs.put(new JSONObject().put("role", "user").put("content", prompt == null ? "" : prompt));
        } catch (JSONException ignored) {}
        return msgs;
    }
}
