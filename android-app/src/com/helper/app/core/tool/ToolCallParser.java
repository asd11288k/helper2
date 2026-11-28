package com.helper.app.core.tool;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Operit 风格双协议工具调用解析器（支持标准方括号 JSON 指令与 Operit XML 标签调用），
 * 内置 JSON 尾逗号/缺括号/单引号自愈修复与中文/英文工具别名归一化。
 */
public final class ToolCallParser {
    public static final class ParsedCall {
        public final String rawId;
        public final String normalizedId;
        public final JSONObject args;
        public final String parseError;
        public final String format;

        public ParsedCall(String rawId, String normalizedId, JSONObject args, String parseError, String format) {
            this.rawId = rawId == null ? "" : rawId;
            this.normalizedId = normalizedId == null ? "" : normalizedId;
            this.args = args == null ? new JSONObject() : args;
            this.parseError = parseError == null ? "" : parseError;
            this.format = format == null ? "bracket" : format;
        }

        public boolean hasError() {
            return parseError.length() > 0;
        }
    }

    // 格式 1：既有协议 [调用工具:<id> 参数:{...}]
    private static final Pattern BRACKET_CALL = Pattern.compile(
            "\\[\\s*调用工具\\s*[:：]\\s*([\\p{L}\\p{N}_\\-]+)\\s+参数\\s*[:：]\\s*(\\{[\\s\\S]*?\\})\\s*\\]");

    // 格式 2：Operit XML 协议 <tool name="id"><param name="k">v</param></tool> 或 <tool name="id">{...}</tool>
    private static final Pattern XML_TOOL_CALL = Pattern.compile(
            "<tool\\s+name\\s*=\\s*[\"']([^\"']+)[\"']\\s*>([\\s\\S]*?)</tool>",
            Pattern.CASE_INSENSITIVE);

    private static final Pattern XML_PARAM = Pattern.compile(
            "<param\\s+name\\s*=\\s*[\"']([^\"']+)[\"']\\s*>([\\s\\S]*?)</param>",
            Pattern.CASE_INSENSITIVE);

    private static final String[][] ALIASES = {
            {"search_web", "search", "web_search", "搜索网页", "搜索", "网页搜索"},
            {"fetch_web", "fetch", "web_fetch", "visit_web", "抓取网页", "抓取", "读取网页"},
            {"read_file", "read", "cat", "读文件", "读取文件"},
            {"write_file", "write", "create_file", "写文件", "写入文件", "创建文件"},
            {"edit_file", "edit", "replace_file", "patch_file", "编辑文件", "修改文件"},
            {"delete_file", "delete", "rm_file", "remove_file", "删文件", "删除文件"},
            {"list_files", "list", "ls", "list_dir", "列目录", "文件列表"},
            {"search_files", "grep", "find_in_files", "搜索文件", "文件搜索"},
            {"now", "time", "get_time", "current_time", "当前时间", "时间"}
    };

    private ToolCallParser() {}

    public static List<ParsedCall> parseAll(String reply, JSONArray toolList) {
        List<ParsedCall> list = new ArrayList<ParsedCall>();
        if (reply == null || reply.length() == 0) return list;

        Matcher bm = BRACKET_CALL.matcher(reply);
        while (bm.find()) {
            String rawId = bm.group(1);
            String rawJson = bm.group(2);
            list.add(buildFromJson(rawId, rawJson, toolList, "bracket"));
        }

        Matcher xm = XML_TOOL_CALL.matcher(reply);
        while (xm.find()) {
            String rawId = xm.group(1);
            String inner = xm.group(2) == null ? "" : xm.group(2).trim();
            list.add(buildFromXml(rawId, inner, toolList));
        }

        // 截断自愈：如果完整正则没匹配到，但出现半截 [调用工具:xxx 参数:{... 尝试补齐右括号修复
        if (list.isEmpty()) {
            ParsedCall repaired = tryRepairTruncatedBracket(reply, toolList);
            if (repaired != null) list.add(repaired);
        }
        return list;
    }

    public static String normalizeId(String id, JSONArray toolList) {
        if (id == null) return "";
        String s = id.trim().toLowerCase(Locale.US);
        for (int i = 0; i < ALIASES.length; i++) {
            for (int j = 0; j < ALIASES[i].length; j++) {
                if (ALIASES[i][j].equals(s)) return ALIASES[i][0];
            }
        }
        if (toolList != null) {
            for (int i = 0; i < toolList.length(); i++) {
                JSONObject t = toolList.optJSONObject(i);
                if (t == null) continue;
                String tid = t.optString("id", "");
                String tname = t.optString("name", "");
                if (s.equals(tid.toLowerCase(Locale.US)) || s.equals(tname.toLowerCase(Locale.US))) {
                    return tid;
                }
            }
        }
        return s;
    }

    public static String stripToolSyntax(String reply) {
        if (reply == null) return "";
        String out = BRACKET_CALL.matcher(reply).replaceAll("");
        out = XML_TOOL_CALL.matcher(out).replaceAll("");
        out = out.replaceAll("\\[\\s*调用工具[^\\]]*\\]?", "");
        return out.trim();
    }

    private static ParsedCall buildFromJson(String rawId, String rawJson, JSONArray toolList, String fmt) {
        String normId = normalizeId(rawId, toolList);
        try {
            return new ParsedCall(rawId, normId, new JSONObject(rawJson), "", fmt);
        } catch (Exception firstErr) {
            String fixed = repairJson(rawJson);
            try {
                return new ParsedCall(rawId, normId, new JSONObject(fixed), "", fmt + "-repaired");
            } catch (Exception secondErr) {
                JSONObject errArgs = new JSONObject();
                try { errArgs.put("_raw", rawJson); } catch (JSONException ignored) {}
                return new ParsedCall(rawId, normId, errArgs, "参数 JSON 无法解析: " + firstErr.getMessage(), fmt);
            }
        }
    }

    private static ParsedCall buildFromXml(String rawId, String inner, JSONArray toolList) {
        String normId = normalizeId(rawId, toolList);
        JSONObject args = new JSONObject();
        Matcher pm = XML_PARAM.matcher(inner);
        int paramCount = 0;
        while (pm.find()) {
            paramCount++;
            String k = pm.group(1).trim();
            String v = pm.group(2);
            try {
                args.put(k, v == null ? "" : v.trim());
            } catch (JSONException ignored) {}
        }
        if (paramCount > 0) {
            return new ParsedCall(rawId, normId, args, "", "xml");
        }
        if (inner.startsWith("{")) {
            return buildFromJson(rawId, inner, toolList, "xml-json");
        }
        return new ParsedCall(rawId, normId, args, "", "xml");
    }

    private static ParsedCall tryRepairTruncatedBracket(String reply, JSONArray toolList) {
        Pattern p = Pattern.compile("\\[\\s*调用工具\\s*[:：]\\s*([\\p{L}\\p{N}_\\-]+)\\s+参数\\s*[:：]\\s*(\\{[\\s\\S]+)$");
        Matcher m = p.matcher(reply.trim());
        if (!m.find()) return null;
        String rawId = m.group(1);
        String body = m.group(2).trim();
        if (body.endsWith("]")) body = body.substring(0, body.length() - 1).trim();
        String repaired = repairJson(body);
        return buildFromJson(rawId, repaired, toolList, "bracket-truncated");
    }

    private static String repairJson(String raw) {
        if (raw == null) return "{}";
        String s = raw.trim();
        // 移除尾随逗号
        s = s.replaceAll(",\\s*([}\\]])", "$1");
        // 补齐缺失的闭合大括号
        int opens = 0;
        int closes = 0;
        boolean inStr = false;
        boolean esc = false;
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (esc) { esc = false; continue; }
            if (c == '\\') { esc = true; continue; }
            if (c == '"') { inStr = !inStr; continue; }
            if (!inStr) {
                if (c == '{') opens++;
                else if (c == '}') closes++;
            }
        }
        if (inStr) s = s + "\"";
        while (closes < opens) {
            s = s + "}";
            closes++;
        }
        return s;
    }
}
