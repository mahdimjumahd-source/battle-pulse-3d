package com.example.ui

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.Logout
import androidx.compose.material.icons.rounded.DarkMode
import androidx.compose.material.icons.rounded.Info
import androidx.compose.material.icons.rounded.Language
import androidx.compose.material.icons.rounded.Mic
import androidx.compose.material.icons.rounded.OpenInNew
import androidx.compose.material.icons.rounded.Person
import androidx.compose.material.icons.rounded.SwapHoriz
import androidx.compose.material.icons.rounded.Tune
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Slider
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import com.example.data.GameCatalog
import com.example.data.Localization
import com.example.data.PlayerProfile
import com.example.ui.theme.CyanPulse
import com.example.ui.theme.EmberCoral
import com.example.ui.theme.ObsidianBg
import com.example.ui.theme.TacticalEmerald
import java.util.Locale

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun SettingsTab(
    profile: PlayerProfile,
    onUpdateSettings: (Map<String, Any>) -> Unit,
    onUpdateDisplayName: (String) -> Unit,
    onGoCharacters: () -> Unit,
    onSignOut: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val context = LocalContext.current
    val lang = profile.language
    var showFounderAnswer by remember { mutableStateOf(false) }
    var usernameDraft by remember(profile.displayName) { mutableStateOf(profile.displayName.take(20)) }
    LaunchedEffect(profile.displayName) {
        if (usernameDraft.isBlank()) usernameDraft = profile.displayName.take(20)
    }
    var micGranted by remember {
        mutableStateOf(
            ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) ==
                PackageManager.PERMISSION_GRANTED
        )
    }

    val micLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.RequestPermission()
    ) { granted ->
        micGranted = granted
    }

    LazyColumn(
        modifier = modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        item {
            Text(Localization.t(lang, "settings_title"), style = MaterialTheme.typography.headlineMedium)
        }

        // Editable Profile / Username Card
        item {
            Card(
                shape = RoundedCornerShape(20.dp),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant),
                border = BorderStroke(1.dp, CyanPulse.copy(alpha = 0.45f)),
            ) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Icon(Icons.Rounded.Person, null, tint = CyanPulse)
                        Text(Localization.t(lang, "profile_title"), style = MaterialTheme.typography.titleMedium)
                    }
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        OutlinedTextField(
                            value = usernameDraft,
                            onValueChange = { if (it.length <= 20) usernameDraft = it },
                            label = { Text(Localization.t(lang, "username_label")) },
                            singleLine = true,
                            modifier = Modifier
                                .weight(1f)
                                .testTag("settings_username_input"),
                        )
                        Button(
                            onClick = { onUpdateDisplayName(usernameDraft) },
                            shape = RoundedCornerShape(12.dp),
                            colors = ButtonDefaults.buttonColors(containerColor = CyanPulse, contentColor = ObsidianBg),
                            modifier = Modifier
                                .height(52.dp)
                                .testTag("settings_save_username_button"),
                        ) {
                            Text(Localization.t(lang, "save_name"), fontWeight = FontWeight.Bold)
                        }
                    }
                    Text(
                        text = "${usernameDraft.length}/20",
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
        }

        // Character Switch Shortcut
        item {
            Button(
                onClick = onGoCharacters,
                shape = RoundedCornerShape(16.dp),
                colors = ButtonDefaults.buttonColors(containerColor = CyanPulse, contentColor = ObsidianBg),
                modifier = Modifier
                    .fillMaxWidth()
                    .height(50.dp)
                    .testTag("settings_switch_char_button"),
            ) {
                Icon(Icons.Rounded.SwapHoriz, null)
                Spacer(Modifier.width(8.dp))
                Text(Localization.t(lang, "switch_char"), fontWeight = FontWeight.Bold)
            }
        }

        // Language Picker (All 7 Languages)
        item {
            Card(
                shape = RoundedCornerShape(20.dp),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant),
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
            ) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Icon(Icons.Rounded.Language, null, tint = CyanPulse)
                        Text(Localization.t(lang, "language_label"), style = MaterialTheme.typography.titleMedium)
                    }
                    FlowRow(
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalArrangement = Arrangement.spacedBy(4.dp),
                    ) {
                        GameCatalog.languages.forEach { (code, label) ->
                            FilterChip(
                                selected = profile.language == code,
                                onClick = { onUpdateSettings(mapOf("language" to code)) },
                                label = { Text(label) },
                                modifier = Modifier.testTag("lang_chip_$code"),
                            )
                        }
                    }
                }
            }
        }

        // Graphics, Controls, Audio & Theme
        item {
            Card(
                shape = RoundedCornerShape(20.dp),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant),
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
            ) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Icon(Icons.Rounded.Tune, null, tint = EmberCoral)
                        Text(Localization.t(lang, "graphics_label"), style = MaterialTheme.typography.titleMedium)
                    }
                    FlowRow(
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalArrangement = Arrangement.spacedBy(4.dp),
                    ) {
                        listOf("low", "medium", "high", "ultra").forEach { q ->
                            FilterChip(
                                selected = profile.quality == q,
                                onClick = { onUpdateSettings(mapOf("quality" to q)) },
                                label = { Text(Localization.t(lang, "quality_$q")) },
                                modifier = Modifier.testTag("quality_chip_$q"),
                            )
                        }
                    }

                    Text(Localization.t(lang, "camera_mode"), style = MaterialTheme.typography.titleMedium)
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        FilterChip(
                            selected = profile.cameraMode != "tpp",
                            onClick = { onUpdateSettings(mapOf("cameraMode" to "fps")) },
                            label = { Text(Localization.t(lang, "camera_fps")) },
                            modifier = Modifier.testTag("settings_camera_fps"),
                        )
                        FilterChip(
                            selected = profile.cameraMode == "tpp",
                            onClick = { onUpdateSettings(mapOf("cameraMode" to "tpp")) },
                            label = { Text(Localization.t(lang, "camera_tpp")) },
                            modifier = Modifier.testTag("settings_camera_tpp"),
                        )
                    }

                    Text(Localization.t(lang, "render_style"), style = MaterialTheme.typography.titleMedium)
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        FilterChip(
                            selected = profile.renderStyle != "2d",
                            onClick = { onUpdateSettings(mapOf("renderStyle" to "3d")) },
                            label = { Text(Localization.t(lang, "render_3d")) },
                            modifier = Modifier.testTag("settings_render_3d"),
                        )
                        FilterChip(
                            selected = profile.renderStyle == "2d",
                            onClick = { onUpdateSettings(mapOf("renderStyle" to "2d")) },
                            label = { Text(Localization.t(lang, "render_2d")) },
                            modifier = Modifier.testTag("settings_render_2d"),
                        )
                    }

                    Text("${Localization.t(lang, "target_score_label")}: ${profile.targetScore}", style = MaterialTheme.typography.titleMedium)
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        listOf(20L, 35L, 50L).forEach { pts ->
                            FilterChip(
                                selected = profile.targetScore == pts,
                                onClick = { onUpdateSettings(mapOf("targetScore" to pts)) },
                                label = { Text("$pts") },
                                modifier = Modifier.testTag("settings_target_$pts"),
                            )
                        }
                    }

                    Text(Localization.t(lang, "bot_difficulty"), style = MaterialTheme.typography.titleMedium)
                    FlowRow(
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalArrangement = Arrangement.spacedBy(4.dp),
                    ) {
                        listOf("easy", "normal", "hard", "impossible").forEach { diff ->
                            FilterChip(
                                selected = profile.botDifficulty == diff,
                                onClick = { onUpdateSettings(mapOf("botDifficulty" to diff)) },
                                label = { Text(Localization.t(lang, "diff_$diff")) },
                                modifier = Modifier.testTag("settings_bot_diff_$diff"),
                            )
                        }
                    }

                    Column {
                        Text(
                            "${Localization.t(lang, "bot_count")}: ${profile.botCount}",
                            style = MaterialTheme.typography.bodyLarge,
                        )
                        Slider(
                            value = profile.botCount.toFloat(),
                            onValueChange = { onUpdateSettings(mapOf("botCount" to it.toLong())) },
                            valueRange = 5f..10f,
                            steps = 4,
                        )
                    }

                    Text(Localization.t(lang, "control_mode"), style = MaterialTheme.typography.titleMedium)
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        FilterChip(
                            selected = profile.controlMode == "touch",
                            onClick = { onUpdateSettings(mapOf("controlMode" to "touch")) },
                            label = { Text(Localization.t(lang, "control_touch")) },
                        )
                        FilterChip(
                            selected = profile.controlMode == "keyboard",
                            onClick = { onUpdateSettings(mapOf("controlMode" to "keyboard")) },
                            label = { Text(Localization.t(lang, "control_keyboard")) },
                        )
                    }

                    Column {
                        Text(
                            "${Localization.t(lang, "sensitivity")}: ${String.format(Locale.US, "%.1f", profile.sensitivity)}",
                            style = MaterialTheme.typography.bodyLarge,
                        )
                        Slider(
                            value = profile.sensitivity.toFloat(),
                            onValueChange = { onUpdateSettings(mapOf("sensitivity" to it.toDouble())) },
                            valueRange = 0.2f..3.0f,
                        )
                    }

                    SettingToggleRow(
                        label = Localization.t(lang, "auto_aim"),
                        checked = profile.autoAim,
                        onCheckedChange = { onUpdateSettings(mapOf("autoAim" to it)) },
                    )
                    SettingToggleRow(
                        label = Localization.t(lang, "sound_sfx"),
                        checked = profile.soundEnabled,
                        onCheckedChange = { onUpdateSettings(mapOf("soundEnabled" to it)) },
                    )
                    SettingToggleRow(
                        label = Localization.t(lang, "dark_theme"),
                        checked = profile.darkTheme,
                        onCheckedChange = { onUpdateSettings(mapOf("darkTheme" to it)) },
                    )

                    HorizontalDivider(color = MaterialTheme.colorScheme.outline.copy(alpha = 0.5f))

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Icon(Icons.Rounded.Mic, null, tint = if (micGranted) TacticalEmerald else EmberCoral)
                            Text(Localization.t(lang, "mic_voice"), style = MaterialTheme.typography.bodyLarge)
                        }
                        if (micGranted) {
                            Text(Localization.t(lang, "mic_granted"), color = TacticalEmerald, fontWeight = FontWeight.Bold)
                        } else {
                            OutlinedButton(
                                onClick = { micLauncher.launch(Manifest.permission.RECORD_AUDIO) },
                                modifier = Modifier.testTag("request_mic_button"),
                            ) {
                                Text(Localization.t(lang, "mic_request"))
                            }
                        }
                    }
                }
            }
        }

        // About & Fixed Identity Card ("صنع بواسطة Mahdi" + YouTube + "أسسني مهدي.")
        item {
            Card(
                shape = RoundedCornerShape(20.dp),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant),
                border = BorderStroke(1.dp, CyanPulse.copy(alpha = 0.5f)),
                modifier = Modifier.fillMaxWidth(),
            ) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Icon(Icons.Rounded.Info, null, tint = CyanPulse)
                        Text(Localization.t(lang, "about_title"), style = MaterialTheme.typography.titleLarge)
                    }

                    Text(
                        text = Localization.t(lang, "made_by"),
                        style = MaterialTheme.typography.titleMedium,
                        color = CyanPulse,
                        fontWeight = FontWeight.Bold,
                    )

                    OutlinedButton(
                        onClick = {
                            val intent = Intent(Intent.ACTION_VIEW, Uri.parse(Localization.YOUTUBE_URL))
                            context.startActivity(intent)
                        },
                        shape = RoundedCornerShape(14.dp),
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(48.dp)
                            .testTag("about_youtube_button"),
                    ) {
                        Icon(Icons.Rounded.OpenInNew, null, modifier = Modifier.size(18.dp))
                        Spacer(Modifier.width(8.dp))
                        Text("${Localization.t(lang, "youtube_channel")} — @mhdy_m7006")
                    }

                    OutlinedButton(
                        onClick = { showFounderAnswer = !showFounderAnswer },
                        shape = RoundedCornerShape(14.dp),
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(48.dp)
                            .testTag("who_founded_button"),
                    ) {
                        Text(Localization.t(lang, "founder_q"))
                    }

                    if (showFounderAnswer) {
                        Surface(
                            shape = RoundedCornerShape(12.dp),
                            color = TacticalEmerald.copy(alpha = 0.16f),
                            modifier = Modifier.fillMaxWidth(),
                        ) {
                            Text(
                                text = Localization.t(lang, "founder_a"),
                                style = MaterialTheme.typography.titleMedium,
                                color = TacticalEmerald,
                                fontWeight = FontWeight.Bold,
                                modifier = Modifier.padding(12.dp),
                            )
                        }
                    }
                }
            }
        }

        // Sign Out
        item {
            OutlinedButton(
                onClick = onSignOut,
                shape = RoundedCornerShape(16.dp),
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.error),
                colors = ButtonDefaults.outlinedButtonColors(contentColor = MaterialTheme.colorScheme.error),
                modifier = Modifier
                    .fillMaxWidth()
                    .height(50.dp)
                    .testTag("sign_out_button"),
            ) {
                Icon(Icons.AutoMirrored.Rounded.Logout, null)
                Spacer(Modifier.width(8.dp))
                Text(Localization.t(lang, "sign_out"), fontWeight = FontWeight.Bold)
            }
        }
    }
}

@Composable
private fun SettingToggleRow(
    label: String,
    checked: Boolean,
    onCheckedChange: (Boolean) -> Unit,
) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(label, style = MaterialTheme.typography.bodyLarge)
        Switch(checked = checked, onCheckedChange = onCheckedChange)
    }
}
