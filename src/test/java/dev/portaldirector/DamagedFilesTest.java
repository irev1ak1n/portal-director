package dev.portaldirector;

import dev.portaldirector.group.GroupManager;
import dev.portaldirector.scene.SceneManager;
import dev.portaldirector.scene.SceneStore;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.io.File;
import java.io.IOException;
import java.nio.file.Files;
import java.util.logging.Logger;

import static org.junit.jupiter.api.Assertions.*;

class DamagedFilesTest {

    private static final String BROKEN = "groups:\n  Cast:\n   members: [unclosed\n";

    @TempDir
    File dir;

    private final Logger log = Logger.getLogger("test");

    private String keptCopy(String name) throws IOException {
        File[] kept = dir.listFiles((d, n) -> n.startsWith(name + ".broken-"));
        assertNotNull(kept);
        assertEquals(1, kept.length, "one copy of " + name + " is kept");

        return Files.readString(kept[0].toPath());
    }

    @Test
    void aDamagedGroupsFileIsKeptWhenGroupsAreSavedAgain() throws IOException {
        File file = new File(dir, "groups.yml");
        Files.writeString(file.toPath(), BROKEN);

        GroupManager groups = new GroupManager(file, log);
        groups.load();
        groups.save();

        assertEquals(BROKEN, keptCopy("groups.yml"));
    }

    @Test
    void aDamagedSceneIsKeptWhenANewOneTakesItsName() throws IOException {
        String text = "world: world\nportals: [unclosed\n";
        Files.writeString(new File(dir, "default.yml").toPath(), text);
        Files.write(new File(dir, "default.blocks").toPath(), new byte[]{0, 0, 0, 0, 0, 0, 0, 0});

        SceneManager scenes = new SceneManager(new SceneStore(dir), log);
        scenes.loadAll(null);

        assertNull(scenes.get("default"));
        assertEquals(text, keptCopy("default.yml"));
        assertEquals(1, dir.listFiles((d, n) -> n.startsWith("default.blocks.broken-")).length);
    }

    @Test
    void aJoinBlockThisVersionDoesNotKnowSurvivesASave() throws IOException {
        File file = new File(dir, "groups.yml");
        Files.writeString(file.toPath(), "groups:\n  Cast:\n    join-block: BLOCK_FROM_A_NEWER_VERSION\n    members: {}\n");

        GroupManager groups = new GroupManager(file, log);
        groups.load();
        groups.save();

        assertNull(groups.get("Cast").joinBlock());
        assertTrue(Files.readString(file.toPath()).contains("join-block: BLOCK_FROM_A_NEWER_VERSION"));
    }
}
