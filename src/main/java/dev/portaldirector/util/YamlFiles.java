package dev.portaldirector.util;

import org.bukkit.configuration.InvalidConfigurationException;
import org.bukkit.configuration.file.YamlConfiguration;

import java.io.File;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.logging.Logger;

/** Reads the plugin's own YAML files without ever letting a damaged one be silently replaced by an empty one. */
public final class YamlFiles {

    private YamlFiles() {
    }

    /** Throws when the file cannot be parsed, unlike {@link YamlConfiguration#loadConfiguration}. */
    public static YamlConfiguration read(File file) throws IOException {
        YamlConfiguration y = new YamlConfiguration();

        try {
            y.load(file);
        } catch (InvalidConfigurationException e) {
            throw new IOException(file.getName() + " is not valid YAML: " + e.getMessage(), e);
        }

        return y;
    }

    /** A damaged file is kept under another name and reported, and an empty configuration is returned. */
    public static YamlConfiguration readOrSetAside(File file, Logger log) {
        try {
            return read(file);
        } catch (IOException e) {
            log.severe(e.getMessage());
            setAside(file, log);
            return new YamlConfiguration();
        }
    }

    public static void setAside(File file, Logger log) {
        if (!file.exists()) return;

        String stamp = LocalDateTime.now().format(DateTimeFormatter.ofPattern("yyyyMMdd-HHmmss"));
        File kept = new File(file.getParentFile(), file.getName() + ".broken-" + stamp);

        try {
            Files.move(file.toPath(), kept.toPath(), StandardCopyOption.REPLACE_EXISTING);
            log.severe("Kept the damaged file as " + kept.getName() + ". Repair it and rename it back to recover its contents.");
        } catch (IOException e) {
            log.severe("Could not set aside " + file.getName() + ": " + e.getMessage());
        }
    }
}
