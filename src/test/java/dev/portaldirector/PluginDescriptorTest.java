package dev.portaldirector;

import org.bukkit.configuration.ConfigurationSection;
import org.bukkit.configuration.file.YamlConfiguration;
import org.junit.jupiter.api.Test;

import java.io.InputStreamReader;
import java.io.Reader;
import java.nio.charset.StandardCharsets;
import java.util.HashSet;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.*;

class PluginDescriptorTest {

    // Permission names contain dots, so the default path separator cannot be used.
    private static YamlConfiguration descriptor() throws Exception {
        YamlConfiguration y = new YamlConfiguration();
        y.options().pathSeparator('/');

        try (Reader in = new InputStreamReader(PluginDescriptorTest.class.getResourceAsStream("/plugin.yml"), StandardCharsets.UTF_8)) {
            y.load(in);
        }

        return y;
    }

    @Test
    void theAdminPermissionGrantsEveryOtherPermission() throws Exception {
        ConfigurationSection permissions = descriptor().getConfigurationSection("permissions");

        Set<String> others = new HashSet<>(permissions.getKeys(false));
        others.remove("portaldirector.admin");

        assertEquals(others, permissions.getConfigurationSection("portaldirector.admin/children").getKeys(false));
    }

    @Test
    void theOldestSupportedApiVersionIsDeclared() throws Exception {
        assertEquals("1.20", descriptor().getString("api-version"));
    }
}
