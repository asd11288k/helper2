package com.helper.app.core.attachment;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStreamWriter;
import java.io.Writer;
import java.nio.charset.Charset;
import java.util.Locale;

/**
 * Operit 风格工作区沙箱文件系统：
 * 严格隔离在 App 私有 toolfiles/ 目录内，禁止路径穿越与可执行脚本写入。
 * 提供完整文件能力：read_file（支持行号分段）、write_file/create_file、edit_file（精准局部替换）、
 * delete_file、list_files（含大小与时间）、search_files（全沙箱内容检索）。
 */
public final class WorkspaceFileSystem {
    private static final Charset UTF8 = Charset.forName("UTF-8");
    private static final String[] FORBIDDEN_EXTS = {
            ".sh", ".bash", ".zsh", ".apk", ".dex", ".so", ".exe", ".bat", ".cmd", ".ps1", ".jar"
    };

    private final File root;

    public WorkspaceFileSystem(File sandboxRoot) {
        this.root = sandboxRoot == null ? new File("toolfiles") : sandboxRoot;
        if (!this.root.exists()) this.root.mkdirs();
    }

    public File root() {
        return root;
    }

    public JSONObject readFile(String path, int offsetLine, int limitLines) throws Exception {
        File target = resolveSafe(path, false);
        if (!target.exists() || !target.isFile()) {
            return err("文件不存在: " + path);
        }
        String content = readUtf8(target);
        String[] lines = content.split("\n", -1);
        int totalLines = lines.length;
        int start = Math.max(1, offsetLine <= 0 ? 1 : offsetLine);
        int limit = limitLines <= 0 ? 200 : Math.min(limitLines, 500);
        int end = Math.min(totalLines, start + limit - 1);

        StringBuilder sb = new StringBuilder();
        for (int i = start - 1; i < end; i++) {
            if (sb.length() > 0) sb.append('\n');
            sb.append(i + 1).append(": ").append(lines[i]);
        }

        JSONObject o = new JSONObject();
        o.put("ok", true);
        o.put("path", relativePath(target));
        o.put("size", target.length());
        o.put("totalLines", totalLines);
        o.put("startLine", start);
        o.put("endLine", end);
        o.put("hasMore", end < totalLines);
        o.put("content", sb.toString());
        return o;
    }

    public JSONObject writeFile(String path, String content) throws Exception {
        File target = resolveSafe(path, true);
        if (target.exists() && target.isFile()) snapshotBackup(target, "overwrite");
        File parent = target.getParentFile();
        if (parent != null && !parent.exists()) parent.mkdirs();
        String text = content == null ? "" : content;
        Writer w = new OutputStreamWriter(new FileOutputStream(target), UTF8);
        try {
            w.write(text);
        } finally {
            w.close();
        }
        JSONObject o = new JSONObject();
        o.put("ok", true);
        o.put("path", relativePath(target));
        o.put("absolutePath", target.getAbsolutePath());
        o.put("bytes", target.length());
        o.put("lines", text.split("\n", -1).length);
        return o;
    }

    public JSONObject editFile(String path, String oldText, String newText) throws Exception {
        if (oldText == null || oldText.length() == 0) {
            return err("缺少 old_text 参数（必须指定要替换的原文片段）");
        }
        File target = resolveSafe(path, true);
        if (!target.exists() || !target.isFile()) {
            return err("文件不存在: " + path);
        }
        String src = readUtf8(target);
        int first = src.indexOf(oldText);
        if (first < 0) {
            return err("未在文件中找到匹配的 old_text 片段，请先用 read_file 核对内容");
        }
        int second = src.indexOf(oldText, first + oldText.length());
        if (second >= 0) {
            return err("old_text 在文件中出现多处，请提供更长的上下文片段以唯一匹配");
        }
        snapshotBackup(target, "edit");
        String replacement = newText == null ? "" : newText;
        String updated = src.substring(0, first) + replacement + src.substring(first + oldText.length());
        Writer w = new OutputStreamWriter(new FileOutputStream(target), UTF8);
        try {
            w.write(updated);
        } finally {
            w.close();
        }
        JSONObject o = new JSONObject();
        o.put("ok", true);
        o.put("path", relativePath(target));
        o.put("bytes", target.length());
        o.put("replacedChars", oldText.length());
        o.put("insertedChars", replacement.length());
        return o;
    }

    public JSONObject deleteFile(String path) throws Exception {
        File target = resolveSafe(path, false);
        if (!target.exists()) return err("文件不存在: " + path);
        if (target.isDirectory()) return err("不支持直接删除目录，请指定具体文件路径");
        String backupId = snapshotBackup(target, "delete");
        boolean ok = target.delete();
        JSONObject o = new JSONObject();
        o.put("ok", ok);
        o.put("path", relativePath(target));
        if (backupId != null && backupId.length() > 0) o.put("backupId", backupId);
        if (!ok) o.put("error", "删除失败");
        return o;
    }

    public JSONObject listFiles(String dir) throws Exception {
        File base = (dir == null || dir.trim().length() == 0) ? root : resolveSafe(dir, false);
        if (!base.exists() || !base.isDirectory()) {
            return err("目录不存在: " + dir);
        }
        JSONArray items = new JSONArray();
        collectFiles(base, items, 0);
        JSONObject o = new JSONObject();
        o.put("ok", true);
        o.put("root", root.getAbsolutePath());
        o.put("count", items.length());
        o.put("files", items);
        return o;
    }

    public JSONObject searchFiles(String query, String dir) throws Exception {
        if (query == null || query.trim().length() == 0) {
            return err("缺少 query 参数");
        }
        File base = (dir == null || dir.trim().length() == 0) ? root : resolveSafe(dir, false);
        if (!base.exists() || !base.isDirectory()) {
            return err("目录不存在: " + dir);
        }
        String needle = query.trim().toLowerCase(Locale.US);
        JSONArray matches = new JSONArray();
        searchRecursive(base, needle, matches, 0);
        JSONObject o = new JSONObject();
        o.put("ok", true);
        o.put("query", query.trim());
        o.put("count", matches.length());
        o.put("matches", matches);
        return o;
    }

    private void collectFiles(File dir, JSONArray out, int depth) throws JSONException {
        if (depth > 4 || out.length() >= 200) return;
        File[] list = dir.listFiles();
        if (list == null) return;
        for (int i = 0; i < list.length; i++) {
            File f = list[i];
            String fn = f.getName();
            if (fn.startsWith(".") || "tool_outputs".equals(fn)) continue;
            if (f.isDirectory()) {
                collectFiles(f, out, depth + 1);
            } else {
                if (fn.endsWith(".tmp") || fn.endsWith(".jsonl")) continue;
                JSONObject item = new JSONObject();
                item.put("path", relativePath(f));
                item.put("size", f.length());
                item.put("modified", f.lastModified());
                out.put(item);
                if (out.length() >= 200) return;
            }
        }
    }

    private void searchRecursive(File dir, String needle, JSONArray out, int depth) {
        if (depth > 4 || out.length() >= 50) return;
        File[] list = dir.listFiles();
        if (list == null) return;
        for (int i = 0; i < list.length; i++) {
            File f = list[i];
            if (f.isDirectory()) {
                searchRecursive(f, needle, out, depth + 1);
            } else if (f.length() <= 512 * 1024) {
                try {
                    String content = readUtf8(f);
                    String[] lines = content.split("\n", -1);
                    for (int ln = 0; ln < lines.length; ln++) {
                        if (lines[ln].toLowerCase(Locale.US).indexOf(needle) >= 0) {
                            JSONObject m = new JSONObject();
                            m.put("path", relativePath(f));
                            m.put("line", ln + 1);
                            String snippet = lines[ln].trim();
                            if (snippet.length() > 160) snippet = snippet.substring(0, 160) + "…";
                            m.put("text", snippet);
                            out.put(m);
                            if (out.length() >= 50) return;
                        }
                    }
                } catch (Exception ignored) {}
            }
        }
    }

    private File resolveSafe(String rawPath, boolean checkWriteExt) throws IOException {
        if (rawPath == null || rawPath.trim().length() == 0) {
            throw new IOException("缺少 path 参数");
        }
        String clean = rawPath.trim().replace('\\', '/');
        while (clean.startsWith("/")) clean = clean.substring(1);
        if (clean.indexOf("..") >= 0) {
            throw new IOException("禁止路径越界（不允许包含 ..）");
        }
        if (checkWriteExt) {
            String low = clean.toLowerCase(Locale.US);
            for (int i = 0; i < FORBIDDEN_EXTS.length; i++) {
                if (low.endsWith(FORBIDDEN_EXTS[i])) {
                    throw new IOException("安全限制：禁止写入可执行后缀文件 (" + FORBIDDEN_EXTS[i] + ")");
                }
            }
        }
        File rootCanon = root.getCanonicalFile();
        File target = new File(rootCanon, clean).getCanonicalFile();
        String rootPrefix = rootCanon.getPath() + File.separator;
        if (!target.getPath().equals(rootCanon.getPath()) && !target.getPath().startsWith(rootPrefix)) {
            throw new IOException("路径超出沙箱范围");
        }
        return target;
    }

    private String relativePath(File f) {
        try {
            String r = root.getCanonicalPath();
            String p = f.getCanonicalPath();
            if (p.startsWith(r + File.separator)) {
                return p.substring(r.length() + 1).replace('\\', '/');
            }
            return f.getName();
        } catch (Exception e) {
            return f.getName();
        }
    }

    private static String readUtf8(File f) throws IOException {
        FileInputStream fis = new FileInputStream(f);
        try {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[4096];
            int n;
            while ((n = fis.read(buf)) != -1) out.write(buf, 0, n);
            return new String(out.toByteArray(), UTF8);
        } finally {
            fis.close();
        }
    }

    private static JSONObject err(String msg) throws JSONException {
        return new JSONObject().put("ok", false).put("error", msg);
    }

    private File backupDir() {
        File d = new File(root, ".trash_backups");
        if (!d.exists()) d.mkdirs();
        return d;
    }

    private String snapshotBackup(File target, String reason) {
        if (target == null || !target.exists() || !target.isFile() || target.length() > 2 * 1024 * 1024) return "";
        try {
            File bdir = backupDir();
            String rel = relativePath(target);
            String safeRel = rel.replace('/', '_').replace('\\', '_').replace(':', '_');
            String id = System.currentTimeMillis() + "_" + reason + "_" + safeRel;
            File dest = new File(bdir, id);
            String raw = readUtf8(target);
            JSONObject meta = new JSONObject();
            meta.put("id", id);
            meta.put("originalPath", rel);
            meta.put("reason", reason);
            meta.put("savedAt", System.currentTimeMillis());
            meta.put("size", target.length());
            meta.put("content", raw);
            Writer w = new OutputStreamWriter(new FileOutputStream(dest), UTF8);
            try { w.write(meta.toString()); } finally { w.close(); }
            pruneOldBackups(bdir, 30);
            return id;
        } catch (Exception ignored) {
            return "";
        }
    }

    private void pruneOldBackups(File bdir, int keep) {
        File[] list = bdir.listFiles();
        if (list == null || list.length <= keep) return;
        java.util.Arrays.sort(list, new java.util.Comparator<File>() {
            public int compare(File a, File b) {
                long diff = b.lastModified() - a.lastModified();
                return diff == 0 ? 0 : (diff > 0 ? 1 : -1);
            }
        });
        for (int i = keep; i < list.length; i++) {
            try { list[i].delete(); } catch (Exception ignored) {}
        }
    }

    public JSONObject listBackups() throws Exception {
        File bdir = backupDir();
        File[] list = bdir.listFiles();
        JSONArray arr = new JSONArray();
        if (list != null) {
            java.util.Arrays.sort(list, new java.util.Comparator<File>() {
                public int compare(File a, File b) {
                    long diff = b.lastModified() - a.lastModified();
                    return diff == 0 ? 0 : (diff > 0 ? 1 : -1);
                }
            });
            for (int i = 0; i < list.length && arr.length() < 30; i++) {
                File f = list[i];
                if (!f.isFile()) continue;
                try {
                    JSONObject meta = new JSONObject(readUtf8(f));
                    JSONObject item = new JSONObject();
                    item.put("backupId", meta.optString("id", f.getName()));
                    item.put("originalPath", meta.optString("originalPath", ""));
                    item.put("reason", meta.optString("reason", ""));
                    item.put("size", meta.optLong("size", 0));
                    item.put("savedAt", meta.optLong("savedAt", f.lastModified()));
                    arr.put(item);
                } catch (Exception ignored) {}
            }
        }
        return new JSONObject().put("ok", true).put("count", arr.length()).put("backups", arr);
    }

    public JSONObject restoreBackup(String backupId) throws Exception {
        if (backupId == null || backupId.trim().length() == 0) return err("缺少 backup_id 参数");
        String cleanId = backupId.trim().replace('/', '_').replace("..", "");
        File src = new File(backupDir(), cleanId);
        if (!src.exists() || !src.isFile()) return err("未找到对应备份: " + backupId);
        JSONObject meta = new JSONObject(readUtf8(src));
        String origPath = meta.optString("originalPath", "");
        String content = meta.optString("content", "");
        if (origPath.length() == 0) return err("备份元数据缺少原路径");
        File target = resolveSafe(origPath, true);
        File parent = target.getParentFile();
        if (parent != null && !parent.exists()) parent.mkdirs();
        Writer w = new OutputStreamWriter(new FileOutputStream(target), UTF8);
        try { w.write(content); } finally { w.close(); }
        return new JSONObject().put("ok", true).put("restoredPath", relativePath(target)).put("bytes", target.length());
    }
}
