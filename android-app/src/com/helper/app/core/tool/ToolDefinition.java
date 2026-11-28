package com.helper.app.core.tool;

import org.json.JSONException;
import org.json.JSONObject;

/**
 * Operit 风格标准化工具定义模型。
 */
public final class ToolDefinition {
    public static final String PERM_AUTO = "auto";
    public static final String PERM_DENY = "deny";

    public final String id;
    public final String name;
    public final String category;
    public final String description;
    public final String paramsSpec;
    public final String defaultPermission;

    public ToolDefinition(
            String id,
            String name,
            String category,
            String description,
            String paramsSpec,
            String defaultPermission) {
        this.id = id == null ? "" : id;
        this.name = name == null ? "" : name;
        this.category = category == null ? "general" : category;
        this.description = description == null ? "" : description;
        this.paramsSpec = paramsSpec == null ? "{}" : paramsSpec;
        this.defaultPermission = defaultPermission == null ? PERM_AUTO : defaultPermission;
    }

    public JSONObject toJson(String currentPermission) {
        JSONObject o = new JSONObject();
        try {
            o.put("id", id);
            o.put("name", name);
            o.put("category", category);
            o.put("desc", description);
            o.put("description", description);
            o.put("params", paramsSpec);
            o.put("permission", currentPermission == null ? defaultPermission : currentPermission);
        } catch (JSONException ignored) {}
        return o;
    }
}
