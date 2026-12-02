package com.helper.app.gateway;

import com.helper.app.Channels;
import com.helper.app.Skills;
import com.helper.app.Store;
import com.helper.app.core.config.ConfigStore;
import com.helper.app.core.log.AppLogger;
import com.helper.app.core.memory.MemoryStore;
import com.helper.app.core.memory.MemoryTableStore;
import com.helper.app.core.plugin.PluginManager;
import com.helper.app.core.prompt.SystemPromptEngine;
import com.helper.app.core.role.RoleResourceStore;
import com.helper.app.core.tool.ToolRegistry;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** v1.5.0：从 LocalGateway 抽离的 7 大类全量备份与恢复服务。 */
public final class BackupService {
    private final Store store;
    private final Channels channels;
    private final Skills skills;
    private final ConfigStore configStore;
    private final PluginManager pluginManager;
    private final RoleResourceStore roleResources;
    private final MemoryStore memoryStore;
    private final MemoryTableStore memoryTableStore;
    private final SystemPromptEngine promptEngine;
    private final ToolRegistry toolRegistry;
    private final AppLogger logger;

    public BackupService(Store store, Channels channels, Skills skills,
                         ConfigStore configStore, PluginManager pluginManager,
                         RoleResourceStore roleResources, MemoryStore memoryStore, MemoryTableStore memoryTableStore,
                         SystemPromptEngine promptEngine, ToolRegistry toolRegistry,
                         AppLogger logger) {
        this.store = store;
        this.channels = channels;
        this.skills = skills;
        this.configStore = configStore;
        this.pluginManager = pluginManager;
        this.roleResources = roleResources;
        this.memoryStore = memoryStore;
        this.memoryTableStore = memoryTableStore;
        this.promptEngine = promptEngine;
        this.toolRegistry = toolRegistry;
        this.logger = logger;
    }

    public JSONObject exportSnapshot(String kernelVersion) {
        JSONObject out = new JSONObject();
        try {
            out.put("format", "helper-operit-backup-v1");
            out.put("exportedAt", System.currentTimeMillis());
            out.put("kernelVersion", kernelVersion);
            out.put("profile", configStore.readProfile());
            out.put("prefs", configStore.readPrefsJson());
            out.put("plugins", pluginManager.listJson());
            out.put("worldbooks", roleResources.listWorldbooks());
            out.put("presets", roleResources.listPresets());
            out.put("memories", memoryStore.listJson());
            if (memoryTableStore != null) out.put("memoryTables", memoryTableStore.exportAll());
            if (channels != null) out.put("channels", channels.channels());
            if (skills != null) out.put("skills", skills.publicJson());
            synchronized (store) {
                out.put("agents", store.agents());
            }
        } catch (JSONException ignored) {}
        if (logger != null) logger.info("CONFIG", "Full backup snapshot exported (including channels & keys)");
        return out;
    }

    public int restoreSnapshot(JSONObject d) throws Exception {
        int restored = 0;
        JSONObject prof = d.optJSONObject("profile");
        if (prof != null) {
            configStore.writeProfile(prof.optString("content", ""), prof.optBoolean("enabled", true));
            restored++;
        }
        JSONObject pr = d.optJSONObject("prefs");
        if (pr != null) {
            configStore.mergeAndWritePrefs(pr);
            restored++;
        }
        JSONArray ags = d.optJSONArray("agents");
        if (ags != null && ags.length() > 0) {
            synchronized (store) {
                restored += store.replaceAgents(ags);
            }
        }
        JSONArray wbs = d.optJSONArray("worldbooks");
        JSONArray pis = d.optJSONArray("promptInserts");
        if (wbs != null || pis != null) {
            roleResources.replaceAll(wbs, pis);
            restored += (wbs == null ? 0 : wbs.length()) + (pis == null ? 0 : pis.length());
        }
        JSONArray pss = d.optJSONArray("presets");
        if (pss != null) {
            roleResources.replacePresets(pss);
            restored += pss.length();
        }
        JSONArray plgs = d.optJSONArray("plugins");
        if (plgs != null) {
            restored += pluginManager.replaceAll(plgs);
            pluginManager.syncToKernel(promptEngine, toolRegistry);
        }
        JSONArray chs = d.optJSONArray("channels");
        if (chs != null && channels != null) {
            channels.importRaw(chs);
            restored += chs.length();
        }
        JSONObject mtObj = d.optJSONObject("memoryTables");
        if (mtObj != null && memoryTableStore != null) restored += memoryTableStore.replaceAll(mtObj);
        JSONArray mems = d.optJSONArray("memories");
        if (mems != null) {
            for (int i = 0; i < mems.length(); i++) {
                JSONObject mo = mems.optJSONObject(i);
                if (mo != null) {
                    memoryStore.saveMemory(mo.optString("title", ""), mo.optString("content", ""), mo.optString("tags", ""));
                    restored++;
                }
            }
        }
        JSONArray sks = d.optJSONArray("skills");
        if (sks != null && skills != null) {
            for (int i = 0; i < sks.length(); i++) {
                JSONObject so = sks.optJSONObject(i);
                if (so == null) continue;
                String nm = so.optString("name", "").trim();
                String pmpt = so.optString("prompt", "").trim();
                if (nm.length() > 0 && pmpt.length() > 0 && !skills.nameExists(nm, null)) {
                    skills.create(nm, so.optString("note", ""), pmpt);
                    restored++;
                }
            }
        }
        if (logger != null) logger.info("CONFIG", "Backup restored items=" + restored);
        return restored;
    }
}
