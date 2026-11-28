package com.helper.app.core.tool;

import org.json.JSONObject;

/**
 * 统一工具执行器接口。
 */
public interface ToolExecutor {
    JSONObject execute(JSONObject args) throws Exception;
}
