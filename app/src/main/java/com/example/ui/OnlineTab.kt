package com.example.ui

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.widget.Toast
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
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
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ExitToApp
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.ContentCopy
import androidx.compose.material.icons.rounded.Groups
import androidx.compose.material.icons.rounded.Login
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Slider
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.example.data.GameCatalog
import com.example.data.Localization
import com.example.data.MatchRoom
import com.example.data.PlayerProfile
import com.example.ui.theme.CyanPulse
import com.example.ui.theme.EmberCoral
import com.example.ui.theme.ObsidianBg
import com.example.ui.theme.TacticalEmerald
import com.example.ui.theme.TeamBlue
import com.example.ui.theme.TeamRed

@Composable
fun OnlineTab(
    profile: PlayerProfile,
    activeRoom: MatchRoom?,
    myRoomsState: UiState<List<MatchRoom>>,
    currentUserId: String,
    onCreateRoom: (mapId: String, modeId: String, maxPlayers: Int, targetScore: Int) -> Unit,
    onJoinRoom: (String) -> Unit,
    onSelectRoom: (String) -> Unit,
    onStartMatch: (MatchRoom) -> Unit,
    onEnterLiveMatch: (MatchRoom) -> Unit,
    onLeaveRoom: (MatchRoom) -> Unit,
    modifier: Modifier = Modifier,
) {
    val context = LocalContext.current
    val lang = profile.language

    var joinCode by remember { mutableStateOf("") }
    var newMapId by remember { mutableStateOf("city") }
    var newModeId by remember { mutableStateOf("deathmatch") }
    var maxPlayers by remember { mutableIntStateOf(10) }
    var targetScore by remember { mutableIntStateOf(35) }

    LazyColumn(
        modifier = modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        item {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(Localization.t(lang, "online_title"), style = MaterialTheme.typography.headlineMedium)
                Surface(
                    shape = RoundedCornerShape(999.dp),
                    color = TacticalEmerald.copy(alpha = 0.16f),
                    border = BorderStroke(1.dp, TacticalEmerald.copy(alpha = 0.5f)),
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        Surface(shape = CircleShape, color = TacticalEmerald, modifier = Modifier.size(8.dp)) {}
                        Text(
                            text = "${Localization.t(lang, "connected")} • ${Localization.t(lang, "online_badge")}",
                            style = MaterialTheme.typography.labelMedium,
                            color = TacticalEmerald,
                        )
                    }
                }
            }
        }

        // Active Room Lobby View
        if (activeRoom != null) {
            item {
                val roster = activeRoom.parsedRoster()
                val bluePlayers = roster.filter { it.team == "blue" }
                val redPlayers = roster.filter { it.team == "red" }
                val isHost = activeRoom.hostId == currentUserId

                Card(
                    shape = RoundedCornerShape(22.dp),
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant),
                    border = BorderStroke(2.dp, CyanPulse),
                    modifier = Modifier.fillMaxWidth(),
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
                                    text = Localization.t(lang, "room_code"),
                                    style = MaterialTheme.typography.labelMedium,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                                Text(
                                    text = activeRoom.roomCode,
                                    style = MaterialTheme.typography.headlineLarge,
                                    color = CyanPulse,
                                )
                            }
                            IconButton(
                                onClick = {
                                    val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                                    cm.setPrimaryClip(ClipData.newPlainText("RoomCode", activeRoom.roomCode))
                                    Toast.makeText(context, Localization.t(lang, "copied"), Toast.LENGTH_SHORT).show()
                                },
                                modifier = Modifier.testTag("copy_room_code_button"),
                            ) {
                                Icon(Icons.Rounded.ContentCopy, contentDescription = Localization.t(lang, "copy_code"), tint = CyanPulse)
                            }
                        }

                        Text(
                            text = "${Localization.t(lang, "map_${activeRoom.mapId}")} • ${Localization.t(lang, "mode_${activeRoom.modeId}")} • ${activeRoom.playerCount}/${activeRoom.maxPlayers} • ${Localization.t(lang, "target_score_label")}: ${activeRoom.targetScore}",
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )

                        // Blue vs Red Real Player Roster
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            TeamRosterColumn(
                                title = Localization.t(lang, "team_blue"),
                                color = TeamBlue,
                                players = bluePlayers,
                                lang = lang,
                                modifier = Modifier.weight(1f),
                            )
                            TeamRosterColumn(
                                title = Localization.t(lang, "team_red"),
                                color = TeamRed,
                                players = redPlayers,
                                lang = lang,
                                modifier = Modifier.weight(1f),
                            )
                        }

                        if (activeRoom.status == "playing") {
                            Button(
                                onClick = { onEnterLiveMatch(activeRoom) },
                                shape = RoundedCornerShape(14.dp),
                                colors = ButtonDefaults.buttonColors(containerColor = TacticalEmerald, contentColor = ObsidianBg),
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .height(50.dp)
                                    .testTag("enter_live_match_button"),
                            ) {
                                Icon(Icons.Rounded.PlayArrow, null)
                                Spacer(Modifier.width(6.dp))
                                Text(Localization.t(lang, "start_match"), fontWeight = FontWeight.Bold)
                            }
                        } else if (isHost && activeRoom.status == "waiting") {
                            val canStart = activeRoom.playerCount >= 2L
                            if (!canStart) {
                                Text(
                                    text = Localization.t(lang, "need_two_players"),
                                    style = MaterialTheme.typography.bodyMedium,
                                    color = EmberCoral,
                                )
                            }
                            Button(
                                onClick = { onStartMatch(activeRoom) },
                                enabled = canStart,
                                shape = RoundedCornerShape(14.dp),
                                colors = ButtonDefaults.buttonColors(containerColor = CyanPulse, contentColor = ObsidianBg),
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .height(50.dp)
                                    .testTag("host_start_match_button"),
                            ) {
                                Icon(Icons.Rounded.PlayArrow, null)
                                Spacer(Modifier.width(6.dp))
                                Text(Localization.t(lang, "start_match"), fontWeight = FontWeight.Bold)
                            }
                        } else if (activeRoom.status == "waiting") {
                            Text(
                                text = Localization.t(lang, "waiting_players"),
                                style = MaterialTheme.typography.bodyMedium,
                                color = CyanPulse,
                            )
                        }

                        OutlinedButton(
                            onClick = { onLeaveRoom(activeRoom) },
                            shape = RoundedCornerShape(14.dp),
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(48.dp)
                                .testTag("leave_room_button"),
                        ) {
                            Icon(Icons.AutoMirrored.Rounded.ExitToApp, null, modifier = Modifier.size(18.dp))
                            Spacer(Modifier.width(6.dp))
                            Text(Localization.t(lang, "leave_room"))
                        }
                    }
                }
            }
        } else {
            // Join Existing Room Card
            item {
                Card(
                    shape = RoundedCornerShape(20.dp),
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant),
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
                ) {
                    Column(
                        modifier = Modifier.padding(16.dp),
                        verticalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        Text(Localization.t(lang, "join_room"), style = MaterialTheme.typography.titleMedium)
                        OutlinedTextField(
                            value = joinCode,
                            onValueChange = { joinCode = it.uppercase().take(6) },
                            label = { Text(Localization.t(lang, "room_code")) },
                            singleLine = true,
                            modifier = Modifier
                                .fillMaxWidth()
                                .testTag("join_room_code_input"),
                        )
                        Button(
                            onClick = { onJoinRoom(joinCode) },
                            enabled = joinCode.length == 6,
                            shape = RoundedCornerShape(14.dp),
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(48.dp)
                                .testTag("join_room_button"),
                        ) {
                            Icon(Icons.Rounded.Login, null, modifier = Modifier.size(18.dp))
                            Spacer(Modifier.width(6.dp))
                            Text(Localization.t(lang, "join_room"), fontWeight = FontWeight.Bold)
                        }
                    }
                }
            }

            // Create New 5v5 Room Card
            item {
                Card(
                    shape = RoundedCornerShape(20.dp),
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant),
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
                ) {
                    Column(
                        modifier = Modifier.padding(16.dp),
                        verticalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        Text(Localization.t(lang, "create_room"), style = MaterialTheme.typography.titleMedium)
                        LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            items(GameCatalog.maps) { m ->
                                FilterChip(
                                    selected = newMapId == m.id,
                                    onClick = { newMapId = m.id },
                                    label = { Text(Localization.t(lang, m.nameKey)) },
                                )
                            }
                        }
                        LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            items(GameCatalog.modes.filter { it.supportsOnline }) { md ->
                                FilterChip(
                                    selected = newModeId == md.id,
                                    onClick = { newModeId = md.id },
                                    label = { Text(Localization.t(lang, md.nameKey)) },
                                )
                            }
                        }
                        Text(
                            text = "${Localization.t(lang, "max_players")}: $maxPlayers",
                            style = MaterialTheme.typography.labelLarge,
                        )
                        Slider(
                            value = maxPlayers.toFloat(),
                            onValueChange = { maxPlayers = it.toInt() },
                            valueRange = 2f..10f,
                            steps = 7,
                        )
                        Text(
                            text = "${Localization.t(lang, "target_score_label")}: $targetScore",
                            style = MaterialTheme.typography.labelLarge,
                        )
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            listOf(20, 35, 50).forEach { pts ->
                                FilterChip(
                                    selected = targetScore == pts,
                                    onClick = { targetScore = pts },
                                    label = { Text("$pts") },
                                    modifier = Modifier.testTag("room_target_chip_$pts"),
                                )
                            }
                        }
                        Button(
                            onClick = { onCreateRoom(newMapId, newModeId, maxPlayers, targetScore) },
                            shape = RoundedCornerShape(14.dp),
                            colors = ButtonDefaults.buttonColors(containerColor = EmberCoral, contentColor = MaterialTheme.colorScheme.onSecondary),
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(50.dp)
                                .testTag("create_room_button"),
                        ) {
                            Icon(Icons.Rounded.Add, null)
                            Spacer(Modifier.width(6.dp))
                            Text(Localization.t(lang, "create_room"), fontWeight = FontWeight.Bold)
                        }
                    }
                }
            }

            // Active Rooms List
            if (myRoomsState is UiState.Success && myRoomsState.data.isNotEmpty()) {
                item {
                    Text(Localization.t(lang, "your_rooms"), style = MaterialTheme.typography.titleMedium)
                }
                items(myRoomsState.data, key = { it.roomCode }) { room ->
                    Card(
                        onClick = { onSelectRoom(room.roomCode) },
                        shape = RoundedCornerShape(16.dp),
                        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant),
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Row(
                            modifier = Modifier.padding(14.dp),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                                Icon(Icons.Rounded.Groups, null, tint = CyanPulse)
                                Column {
                                    Text(room.roomCode, style = MaterialTheme.typography.titleMedium, color = CyanPulse)
                                    Text(
                                        "${Localization.t(lang, "map_${room.mapId}")} • ${room.playerCount}/${room.maxPlayers}",
                                        style = MaterialTheme.typography.bodyMedium,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    )
                                }
                            }
                            Text(
                                Localization.t(lang, "status_${room.status}"),
                                style = MaterialTheme.typography.labelMedium,
                                color = TacticalEmerald,
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun TeamRosterColumn(
    title: String,
    color: androidx.compose.ui.graphics.Color,
    players: List<com.example.data.RoomPlayerState>,
    lang: String,
    modifier: Modifier = Modifier,
) {
    Surface(
        modifier = modifier,
        shape = RoundedCornerShape(14.dp),
        color = color.copy(alpha = 0.1f),
        border = BorderStroke(1.dp, color.copy(alpha = 0.45f)),
    ) {
        Column(
            modifier = Modifier.padding(10.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            Text(title, style = MaterialTheme.typography.labelLarge, color = color, fontWeight = FontWeight.Bold)
            if (players.isEmpty()) {
                Text("—", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            } else {
                players.forEach { p ->
                    Column {
                        Text(p.name, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.SemiBold)
                        Text(
                            Localization.t(lang, "char_${if (p.characterId == "custom_skin") "custom" else p.characterId}_name"),
                            style = MaterialTheme.typography.labelMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
            }
        }
    }
}
