package com.helper.app.core.tool;

import com.helper.app.Tools;
import com.helper.app.core.attachment.WorkspaceFileSystem;
import com.helper.app.core.log.AppLogger;
import com.helper.app.core.memory.MemoryStore;
import org.json.JSONObject;

/**
 * 内置工具统一注册引导器（共 11 个标准工具：网络 2 + 文件 6 + 长期记忆 2 + 系统 1）。
 */
public final class BuiltinToolsBootstrap {
    private BuiltinToolsBootstrap() {}

    public static void registerAll(
            ToolRegistry registry,
            final Tools legacyTools,
            final WorkspaceFileSystem fs,
            final MemoryStore memoryStore) {
        registerAll(registry, legacyTools, fs, memoryStore, null);
    }

    public static void registerAll(
            ToolRegistry registry,
            final Tools legacyTools,
            final WorkspaceFileSystem fs,
            final MemoryStore memoryStore,
            final AppLogger logger) {
        if (registry == null) return;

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

        registry.register(
                new ToolDefinition(
                        "save_memory", "保存长期记忆", "memory",
                        "将用户的长期偏好、重要背景或待办事实保存到本地长期记忆库，跨会话生效",
                        "{\"title\":\"简短标题\",\"content\":\"记忆内容\",\"tags\":\"逗号分隔标签\"}",
                        ToolDefinition.PERM_AUTO),
                new ToolExecutor() {
                    public JSONObject execute(JSONObject args) throws Exception {
                        if (memoryStore == null) throw new Exception("记忆引擎未初始化");
                        JSONObject saved = memoryStore.saveMemory(
                                args.optString("title", ""),
                                args.optString("content", ""),
                                args.optString("tags", ""));
                        if (saved == null) return new JSONObject().put("ok", false).put("error", "标题和内容不能同时为空");
                        return new JSONObject().put("ok", true).put("memory", saved);
                    }
                });

        registry.register(
                new ToolDefinition(
                        "search_memory", "检索长期记忆", "memory",
                        "按关键词搜索本地长期记忆库中保存的用户偏好与历史事实",
                        "{\"query\":\"搜索关键词\"}",
                        ToolDefinition.PERM_AUTO),
                new ToolExecutor() {
                    public JSONObject execute(JSONObject args) throws Exception {
                        if (memoryStore == null) throw new Exception("记忆引擎未初始化");
                        return new JSONObject()
                                .put("ok", true)
                                .put("memories", memoryStore.search(args.optString("query", ""), 5));
                    }
                });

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

        registry.register(
                new ToolDefinition(
                        "list_file_backups", "查看文件备份", "file",
                        "列出沙箱文件在删除、覆盖或编辑前自动保留的快照备份，可用于误删找回",
                        "{}",
                        ToolDefinition.PERM_AUTO),
                new ToolExecutor() {
                    public JSONObject execute(JSONObject args) throws Exception {
                        return fs.listBackups();
                    }
                });

        registry.register(
                new ToolDefinition(
                        "restore_file_backup", "恢复备份文件", "file",
                        "按 backup_id 将误删或覆盖前的沙箱文件恢复回原路径",
                        "{\"backup_id\":\"从 list_file_backups 获取的备份ID\"}",
                        ToolDefinition.PERM_AUTO),
                new ToolExecutor() {
                    public JSONObject execute(JSONObject args) throws Exception {
                        return fs.restoreBackup(args.optString("backup_id", ""));
                    }
                });

        registry.register(
                new ToolDefinition(
                        "read_logs", "查看运行日志", "system",
                        "读取应用最近脱敏后的内核运行日志（排查报错、中断原因与工具执行记录，对齐 Operit）",
                        "{\"limit\":40,\"level\":\"\",\"keyword\":\"\"}",
                        ToolDefinition.PERM_AUTO),
                new ToolExecutor() {
                    public JSONObject execute(JSONObject args) throws Exception {
                        if (logger == null) return new JSONObject().put("ok", false).put("error", "日志模块未初始化");
                        int lim = Math.max(5, Math.min(args.optInt("limit", 40), 120));
                        String lv = args.optString("level", "");
                        String kw = args.optString("keyword", "");
                        org.json.JSONArray logs = logger.query(lv, kw, lim);
                        return new JSONObject().put("ok", true).put("count", logs.length()).put("logs", logs);
                    }
                });
    }
}
