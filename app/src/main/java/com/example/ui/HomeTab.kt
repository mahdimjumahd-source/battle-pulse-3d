package com.example.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Groups
import androidx.compose.material.icons.rounded.Map
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material.icons.rounded.SportsEsports
import androidx.compose.material.icons.rounded.SwapHoriz
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import coil.compose.AsyncImage
import com.example.R
import com.example.data.GameCatalog
import com.example.data.Localization
import com.example.data.PlayerProfile
import com.example.ui.theme.CyanPulse
import com.example.ui.theme.EmberCoral
import com.example.ui.theme.ObsidianBg
import com.example.ui.theme.TacticalEmerald
import java.util.Locale

@Composable
fun HomeTab(
    profile: PlayerProfile,
    selectedMapId: String,
    selectedModeId: String,
    onMapSelected: (String) -> Unit,
    onModeSelected: (String) -> Unit,
    onUpdateSettings: (Map<String, Any>) -> Unit,
    onLaunchSolo: () -> Unit,
    onGoOnline: () -> Unit,
    onGoCharacters: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val lang = profile.language
    val activeChar = GameCatalog.characters.firstOrNull { it.id == profile.selectedCharacter }
        ?: GameCatalog.characters.first()

    val heroPreview = if (LocalInspectionMode.current) {
        painterResource(R.drawable.img_hero_banner_1798754240173)
    } else null
    val charPreview = if (LocalInspectionMode.current) {
        painterResource(activeChar.thumbnailRes)
    } else null

    LazyColumn(
        modifier = modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        // Hero Banner
        item {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .aspectRatio(16f / 9f)
                    .clip(RoundedCornerShape(24.dp))
            ) {
                AsyncImage(
                    model = R.drawable.img_hero_banner_1798754240173,
                    contentDescription = Localization.t(lang, "app_name"),
                    placeholder = heroPreview,
                    error = heroPreview,
                    modifier = Modifier.fillMaxSize(),
                    contentScale = ContentScale.Crop,
                )
                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .background(
                            Brush.verticalGradient(
                                listOf(Color(0x33060B15), Color(0xDD060B15))
                            )
                        )
                )
                Column(
                    modifier = Modifier
                        .align(Alignment.BottomStart)
                        .padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(4.dp),
                ) {
                    Surface(
                        color = EmberCoral.copy(alpha = 0.9f),
                        shape = RoundedCornerShape(999.dp),
                    ) {
                        Text(
                            text = Localization.t(lang, "online_badge"),
                            style = MaterialTheme.typography.labelMedium,
                            color = Color.White,
                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 3.dp),
                        )
                    }
                    Text(
                        text = Localization.t(lang, "app_name"),
                        style = MaterialTheme.typography.headlineLarge,
                        color = Color.White,
                    )
                }
            }
        }

        // Player Level & Stats Card
        item {
            Card(
                shape = RoundedCornerShape(20.dp),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant),
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
            ) {
                Column(
                    modifier = Modifier.padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column {
                            Text(
                                text = profile.displayName,
                                style = MaterialTheme.typography.titleLarge,
                                color = MaterialTheme.colorScheme.onSurface,
                            )
                            Text(
                                text = "${Localization.t(lang, "level")} ${profile.level} • ${profile.xp} XP",
                                style = MaterialTheme.typography.labelMedium,
                                color = MaterialTheme.colorScheme.primary,
                            )
                        }
                        Surface(
                            shape = CircleShape,
                            color = MaterialTheme.colorScheme.primary.copy(alpha = 0.16f),
                            border = BorderStroke(1.5.dp, MaterialTheme.colorScheme.primary),
                        ) {
                            Text(
                                text = "LVL ${profile.level}",
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.primary,
                                modifier = Modifier.padding(horizontal = 12.dp, vertical = 7.dp),
                            )
                        }
                    }

                    LinearProgressIndicator(
                        progress = { profile.xpProgress },
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(8.dp)
                            .clip(RoundedCornerShape(99.dp)),
                        color = MaterialTheme.colorScheme.primary,
                        trackColor = MaterialTheme.colorScheme.outline.copy(alpha = 0.4f),
                    )

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        StatMiniBox(Localization.t(lang, "kills"), profile.kills.toString(), TacticalEmerald, Modifier.weight(1f))
                        StatMiniBox(Localization.t(lang, "deaths"), profile.deaths.toString(), EmberCoral, Modifier.weight(1f))
                        StatMiniBox(Localization.t(lang, "kd"), String.format(Locale.US, "%.1f", profile.kdRatio), CyanPulse, Modifier.weight(1f))
                        StatMiniBox(Localization.t(lang, "win_rate"), "${profile.winRatePercent}%", MaterialTheme.colorScheme.primary, Modifier.weight(1f))
                    }
                }
            }
        }

        // Active Character Strip
        item {
            Card(
                onClick = onGoCharacters,
                shape = RoundedCornerShape(20.dp),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant),
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
                modifier = Modifier
                    .fillMaxWidth()
                    .testTag("home_switch_char_card"),
            ) {
                Row(
                    modifier = Modifier.padding(12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    AsyncImage(
                        model = activeChar.thumbnailRes,
                        contentDescription = Localization.t(lang, activeChar.nameKey),
                        placeholder = charPreview,
                        error = charPreview,
                        modifier = Modifier
                            .size(64.dp)
                            .clip(RoundedCornerShape(14.dp)),
                        contentScale = ContentScale.Crop,
                    )
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = Localization.t(lang, "current_char"),
                            style = MaterialTheme.typography.labelMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                        Text(
                            text = Localization.t(lang, activeChar.nameKey),
                            style = MaterialTheme.typography.titleMedium,
                            color = MaterialTheme.colorScheme.onSurface,
                        )
                    }
                    Surface(
                        shape = RoundedCornerShape(12.dp),
                        color = MaterialTheme.colorScheme.primary.copy(alpha = 0.14f),
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 8.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(4.dp),
                        ) {
                            Icon(Icons.Rounded.SwapHoriz, null, tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(18.dp))
                            Text(
                                text = Localization.t(lang, "switch_char"),
                                style = MaterialTheme.typography.labelMedium,
                                color = MaterialTheme.colorScheme.primary,
                            )
                        }
                    }
                }
            }
        }

        // Map Selector
        item {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    Icon(Icons.Rounded.Map, null, tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(20.dp))
                    Text(Localization.t(lang, "choose_map"), style = MaterialTheme.typography.titleMedium)
                }
                LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    items(GameCatalog.maps) { map ->
                        FilterChip(
                            selected = selectedMapId == map.id,
                            onClick = { onMapSelected(map.id) },
                            label = { Text(Localization.t(lang, map.nameKey)) },
                            modifier = Modifier.testTag("map_chip_${map.id}"),
                        )
                    }
                }
            }
        }

        // Mode Selector
        item {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    Icon(Icons.Rounded.SportsEsports, null, tint = MaterialTheme.colorScheme.secondary, modifier = Modifier.size(20.dp))
                    Text(Localization.t(lang, "choose_mode"), style = MaterialTheme.typography.titleMedium)
                }
                LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    items(GameCatalog.modes) { mode ->
                        FilterChip(
                            selected = selectedModeId == mode.id,
                            onClick = { onModeSelected(mode.id) },
                            label = { Text(Localization.t(lang, mode.nameKey)) },
                            modifier = Modifier.testTag("mode_chip_${mode.id}"),
                        )
                    }
                }
            }
        }

        // Quick Match Setup Pills (Camera FPS/TPP, 3D/2D, Target 35, Bot Difficulty)
        item {
            LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                item {
                    FilterChip(
                        selected = profile.cameraMode == "tpp",
                        onClick = {
                            val next = if (profile.cameraMode == "fps") "tpp" else "fps"
                            onUpdateSettings(mapOf("cameraMode" to next))
                        },
                        label = {
                            Text(
                                if (profile.cameraMode == "tpp") Localization.t(lang, "camera_tpp")
                                else Localization.t(lang, "camera_fps")
                            )
                        },
                        modifier = Modifier.testTag("home_camera_chip"),
                    )
                }
                item {
                    FilterChip(
                        selected = profile.renderStyle == "2d",
                        onClick = {
                            val next = if (profile.renderStyle == "3d") "2d" else "3d"
                            onUpdateSettings(mapOf("renderStyle" to next))
                        },
                        label = {
                            Text(
                                if (profile.renderStyle == "2d") Localization.t(lang, "render_2d")
                                else Localization.t(lang, "render_3d")
                            )
                        },
                        modifier = Modifier.testTag("home_render_chip"),
                    )
                }
                item {
                    FilterChip(
                        selected = true,
                        onClick = {
                            val opts = listOf(20L, 35L, 50L)
                            val curIdx = opts.indexOf(profile.targetScore).coerceAtLeast(0)
                            val next = opts[(curIdx + 1) % opts.size]
                            onUpdateSettings(mapOf("targetScore" to next))
                        },
                        label = { Text("${Localization.t(lang, "target_score_label")}: ${profile.targetScore}") },
                        modifier = Modifier.testTag("home_target_chip"),
                    )
                }
                item {
                    FilterChip(
                        selected = profile.botDifficulty != "easy",
                        onClick = {
                            val diffs = listOf("easy", "normal", "hard", "impossible")
                            val idx = diffs.indexOf(profile.botDifficulty).coerceAtLeast(0)
                            val next = diffs[(idx + 1) % diffs.size]
                            onUpdateSettings(mapOf("botDifficulty" to next))
                        },
                        label = {
                            Text("${Localization.t(lang, "diff_${profile.botDifficulty}")} (${profile.botCount})")
                        },
                        modifier = Modifier.testTag("home_bot_diff_chip"),
                    )
                }
            }
        }

        // Launch Buttons
        item {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Button(
                    onClick = onLaunchSolo,
                    shape = RoundedCornerShape(18.dp),
                    colors = ButtonDefaults.buttonColors(
                        containerColor = CyanPulse,
                        contentColor = ObsidianBg,
                    ),
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(56.dp)
                        .testTag("launch_solo_button"),
                ) {
                    Icon(Icons.Rounded.PlayArrow, null, modifier = Modifier.size(26.dp))
                    Spacer(Modifier.width(8.dp))
                    Text(
                        text = Localization.t(lang, "play_solo"),
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.Bold,
                    )
                }

                OutlinedButton(
                    onClick = onGoOnline,
                    shape = RoundedCornerShape(18.dp),
                    border = BorderStroke(1.5.dp, EmberCoral),
                    colors = ButtonDefaults.outlinedButtonColors(contentColor = EmberCoral),
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(52.dp)
                        .testTag("go_online_button"),
                ) {
                    Icon(Icons.Rounded.Groups, null, modifier = Modifier.size(22.dp))
                    Spacer(Modifier.width(8.dp))
                    Text(
                        text = Localization.t(lang, "play_online"),
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.Bold,
                    )
                }
            }
        }
    }
}

@Composable
private fun StatMiniBox(
    label: String,
    value: String,
    accent: Color,
    modifier: Modifier = Modifier,
) {
    Surface(
        modifier = modifier,
        shape = RoundedCornerShape(12.dp),
        color = MaterialTheme.colorScheme.background.copy(alpha = 0.65f),
    ) {
        Column(
            modifier = Modifier.padding(vertical = 8.dp, horizontal = 6.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Text(
                text = value,
                style = MaterialTheme.typography.titleMedium,
                color = accent,
                fontWeight = FontWeight.Bold,
            )
            Text(
                text = label,
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = 1,
            )
        }
    }
}
