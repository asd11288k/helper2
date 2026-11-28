package com.helper.app.core.tool;

import com.helper.app.Tools;
import com.helper.app.core.attachment.WorkspaceFileSystem;
import org.json.JSONObject;

/**
 * 内置工具统一注册引导器：
 * 将网络搜索/抓网页、完整的工作区文件工具（含 edit_file / delete_file / search_files）与时间工具
 * 全部以标准化 Schema 注册进 ToolRegistry。
 */
public final class BuiltinToolsBootstrap {
    private BuiltinToolsBootstrap() {}

    public static void registerAll(ToolRegistry registry, final Tools legacyTools, final WorkspaceFileSystem fs) {
        if (registry == null) return;

        // 1. 网络搜索（复用经真机验证的国内多源并发搜索）
        registry.register(
                new ToolDefinition(
                        "search_web", "搜索网页", "web",
                        "并发搜索国内与国际多源（Bing/百度/搜狗/夸克/DDG），返回真实来源标题、链接与摘要",
                        "{\"query\":\"关键词\"}",
                        ToolDefinition.PERM_AUTO),
                new ToolExecutor() {
                    public JSONObject execute(JSONObject args) throws Exception {
                        if (legacyTools == null) throw new Exception("搜索模块未初始化");
                        return legacyTools.exec("search_web", args);
                    }
                });

        // 2. 抓取网页
        registry.register(
                new ToolDefinition(
                        "fetch_web", "抓取网页", "web",
                        "抓取指定网址的网页正文并转为纯文本",
                        "{\"url\":\"https://...\"}",
                        ToolDefinition.PERM_AUTO),
                new ToolExecutor() {
                    public JSONObject execute(JSONObject args) throws Exception {
                        if (legacyTools == null) throw new Exception("网页抓取模块未初始化");
                        return legacyTools.exec("fetch_web", args);
                    }
                });

        // 3. 读文件（支持行号分段）
        registry.register(
                new ToolDefinition(
                        "read_file", "读文件", "file",
                        "读取沙箱内文本文件，支持按起始行号和行数分段读取",
                        "{\"path\":\"相对路径\",\"offset\":1,\"limit\":200}",
                        ToolDefinition.PERM_AUTO),
                new ToolExecutor() {
                    public JSONObject execute(JSONObject args) throws Exception {
                        return fs.readFile(
                                args.optString("path", ""),
                                args.optInt("offset", 1),
                                args.optInt("limit", 200));
                    }
                });

        // 4. 写文件 / 创建文件
        registry.register(
                new ToolDefinition(
                        "write_file", "写文件", "file",
                        "在沙箱内创建或覆写文本文件（自动建父目录，禁止可执行后缀）",
                        "{\"path\":\"相对路径\",\"content\":\"文件内容\"}",
                        ToolDefinition.PERM_AUTO),
                new ToolExecutor() {
                    public JSONObject execute(JSONObject args) throws Exception {
                        return fs.writeFile(args.optString("path", ""), args.optString("content", ""));
                    }
                });

        // 5. 局部精准编辑文件（Operit 核心文件能力）
        registry.register(
                new ToolDefinition(
                        "edit_file", "编辑文件", "file",
                        "对沙箱内已有文件执行局部精准文本替换（要求 old_text 唯一匹配）",
                        "{\"path\":\"相对路径\",\"old_text\":\"原片段\",\"new_text\":\"新片段\"}",
                        ToolDefinition.PERM_AUTO),
                new ToolExecutor() {
                    public JSONObject execute(JSONObject args) throws Exception {
                        return fs.editFile(
                                args.optString("path", ""),
                                args.optString("old_text", ""),
                                args.optString("new_text", ""));
                    }
                });

        // 6. 删除文件
        registry.register(
                new ToolDefinition(
                        "delete_file", "删除文件", "file",
                        "安全删除沙箱内的指定文件",
                        "{\"path\":\"相对路径\"}",
                        ToolDefinition.PERM_AUTO),
                new ToolExecutor() {
                    public JSONObject execute(JSONObject args) throws Exception {
                        return fs.deleteFile(args.optString("path", ""));
                    }
                });

        // 7. 列出文件
        registry.register(
                new ToolDefinition(
                        "list_files", "列目录", "file",
                        "递归列出沙箱目录下的文件列表、字节大小与修改时间",
                        "{\"dir\":\"可选子目录\"}",
                        ToolDefinition.PERM_AUTO),
                new ToolExecutor() {
                    public JSONObject execute(JSONObject args) throws Exception {
                        return fs.listFiles(args.optString("dir", ""));
                    }
                });

        // 8. 检索文件内容
        registry.register(
                new ToolDefinition(
                        "search_files", "搜索文件", "file",
                        "在沙箱所有文本文件中按关键词检索匹配行号与内容片段",
                        "{\"query\":\"关键词\",\"dir\":\"可选子目录\"}",
                        ToolDefinition.PERM_AUTO),
                new ToolExecutor() {
                    public JSONObject execute(JSONObject args) throws Exception {
                        return fs.searchFiles(args.optString("query", ""), args.optString("dir", ""));
                    }
                });

        // 9. 当前时间
        registry.register(
                new ToolDefinition(
                        "now", "当前时间", "system",
                        "获取当前日期、星期与指定时区的精确时间（无需联网）",
                        "{\"tz\":\"Asia/Shanghai\"}",
                        ToolDefinition.PERM_AUTO),
                new ToolExecutor() {
                    public JSONObject execute(JSONObject args) throws Exception {
                        if (legacyTools == null) throw new Exception("时间模块未初始化");
                        return legacyTools.exec("now", args);
                    }
                });
    }
}
