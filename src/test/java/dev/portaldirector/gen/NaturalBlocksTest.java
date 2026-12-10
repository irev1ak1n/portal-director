package dev.portaldirector.gen;

import org.bukkit.Material;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class NaturalBlocksTest {

    @Test
    void netherForestGroundIsTerrain() {
        assertTrue(NaturalBlocks.isNatural(Material.CRIMSON_NYLIUM));
        assertTrue(NaturalBlocks.isNatural(Material.WARPED_NYLIUM));
    }

    @Test
    void builtBlocksAreNot() {
        assertFalse(NaturalBlocks.isNatural(Material.STONE_BRICKS));
        assertFalse(NaturalBlocks.isNatural(Material.OAK_PLANKS));
    }
}
