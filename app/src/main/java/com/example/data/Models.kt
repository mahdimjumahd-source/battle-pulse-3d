package com.example.data

import androidx.annotation.DrawableRes
import androidx.annotation.Keep
import com.example.R
import com.google.firebase.Timestamp
import com.google.firebase.firestore.DocumentId
import com.google.firebase.firestore.IgnoreExtraProperties
import com.google.firebase.firestore.ServerTimestamp

@Keep
@IgnoreExtraProperties
data class PlayerProfile(
    @DocumentId val id: String = "",
    val userId: String = "",
    val displayName: String = "Player",
    val selectedCharacter: String = "voxel",
    val level: Long = 1L,
    val xp: Long = 0L,
    val kills: Long = 0L,
    val deaths: Long = 0L,
    val wins: Long = 0L,
    val matchesPlayed: Long = 0L,
    val headshots: Long = 0L,
    val unlockedWeapons: List<String> = listOf("pistol", "rifle", "smg", "sniper", "launcher"),
    val unlockedCharacters: List<String> = listOf("voxel", "soldier", "robot", "striker", "custom_skin"),
    val language: String = "ar",
    val quality: String = "medium",
    val sensitivity: Double = 1.0,
    val autoAim: Boolean = true,
    val soundEnabled: Boolean = true,
    val darkTheme: Boolean = true,
    val controlMode: String = "touch",
    val cameraMode: String = "fps",
    val renderStyle: String = "3d",
    val targetScore: Long = 35L,
    val botDifficulty: String = "normal",
    val botCount: Long = 6L,
    @ServerTimestamp val createdAt: Timestamp? = null,
    @ServerTimestamp val updatedAt: Timestamp? = null,
) {
    val kdRatio: Double
        get() = if (deaths <= 0L) kills.toDouble() else kills.toDouble() / deaths.toDouble()

    val winRatePercent: Int
        get() = if (matchesPlayed <= 0L) 0 else ((wins.toDouble() / matchesPlayed.toDouble()) * 100.0).toInt()

    val xpForNextLevel: Long
        get() = level * 250L

    val xpProgress: Float
        get() {
            val needed = xpForNextLevel.coerceAtLeast(1L)
            return ((xp % needed).toFloat() / needed.toFloat()).coerceIn(0f, 1f)
        }
}

@Keep
@IgnoreExtraProperties
data class MatchRoom(
    @DocumentId val roomCode: String = "",
    val hostId: String = "",
    val hostName: String = "",
    val status: String = "waiting",
    val mapId: String = "city",
    val modeId: String = "deathmatch",
    val language: String = "ar",
    val maxPlayers: Long = 10L,
    val playerCount: Long = 1L,
    val targetScore: Long = 35L,
    val memberUids: List<String> = emptyList(),
    val roster: Map<String, Map<String, Any>> = emptyMap(),
    val events: List<Map<String, Any>> = emptyList(),
    val blueScore: Long = 0L,
    val redScore: Long = 0L,
    val flagOwnerTeam: String = "none",
    val bombState: String = "idle",
    val timeRemainingSec: Long = 300L,
    val winnerTeam: String = "none",
    @ServerTimestamp val createdAt: Timestamp? = null,
    @ServerTimestamp val updatedAt: Timestamp? = null,
) {
    fun parsedRoster(): List<RoomPlayerState> {
        return roster.entries.map { (uid, raw) ->
            RoomPlayerState(
                uid = uid,
                name = raw["name"] as? String ?: "Player",
                characterId = raw["characterId"] as? String ?: "voxel",
                team = raw["team"] as? String ?: "blue",
                weaponId = raw["weaponId"] as? String ?: "rifle",
                x = (raw["x"] as? Number)?.toDouble() ?: 0.0,
                y = (raw["y"] as? Number)?.toDouble() ?: 0.0,
                z = (raw["z"] as? Number)?.toDouble() ?: 0.0,
                ry = (raw["ry"] as? Number)?.toDouble() ?: 0.0,
                hp = (raw["hp"] as? Number)?.toInt() ?: 100,
                kills = (raw["kills"] as? Number)?.toInt() ?: 0,
                deaths = (raw["deaths"] as? Number)?.toInt() ?: 0,
                alive = raw["alive"] as? Boolean ?: true,
                crouching = raw["crouching"] as? Boolean ?: false,
                firing = raw["firing"] as? Boolean ?: false,
            )
        }.sortedWith(compareBy({ it.team }, { -it.kills }, { it.name }))
    }
}

data class RoomPlayerState(
    val uid: String,
    val name: String,
    val characterId: String,
    val team: String,
    val weaponId: String,
    val x: Double = 0.0,
    val y: Double = 0.0,
    val z: Double = 0.0,
    val ry: Double = 0.0,
    val hp: Int = 100,
    val kills: Int = 0,
    val deaths: Int = 0,
    val alive: Boolean = true,
    val crouching: Boolean = false,
    val firing: Boolean = false,
)

data class CharacterOption(
    val id: String,
    val nameKey: String,
    val descKey: String,
    val tagKey: String,
    @DrawableRes val thumbnailRes: Int,
    val speedRating: Int,
    val armorRating: Int,
    val accentHex: Long,
)

data class GameMapOption(
    val id: String,
    val nameKey: String,
    val descKey: String,
)

data class GameModeOption(
    val id: String,
    val nameKey: String,
    val descKey: String,
    val supportsOnline: Boolean,
)

data class MatchLaunchConfig(
    val isOnline: Boolean = false,
    val roomCode: String = "",
    val mapId: String = "city",
    val modeId: String = "deathmatch",
    val characterId: String = "voxel",
    val playerTeam: String = "blue",
    val isHost: Boolean = true,
    val cameraMode: String = "fps",
    val renderStyle: String = "3d",
    val targetScore: Int = 35,
    val botDifficulty: String = "normal",
    val botCount: Int = 6,
)

object GameCatalog {
    val characters: List<CharacterOption> = listOf(
        CharacterOption(
            id = "voxel",
            nameKey = "char_voxel_name",
            descKey = "char_voxel_desc",
            tagKey = "char_voxel_tag",
            thumbnailRes = R.drawable.img_char_voxel_1798754242420,
            speedRating = 85,
            armorRating = 82,
            accentHex = 0xFF00E5FF,
        ),
        CharacterOption(
            id = "soldier",
            nameKey = "char_soldier_name",
            descKey = "char_soldier_desc",
            tagKey = "char_soldier_tag",
            thumbnailRes = R.drawable.img_char_soldier_1798754242930,
            speedRating = 80,
            armorRating = 92,
            accentHex = 0xFF66BB6A,
        ),
        CharacterOption(
            id = "robot",
            nameKey = "char_robot_name",
            descKey = "char_robot_desc",
            tagKey = "char_robot_tag",
            thumbnailRes = R.drawable.img_char_robot_1798754244115,
            speedRating = 78,
            armorRating = 96,
            accentHex = 0xFF29B6F6,
        ),
        CharacterOption(
            id = "striker",
            nameKey = "char_striker_name",
            descKey = "char_striker_desc",
            tagKey = "char_striker_tag",
            thumbnailRes = R.drawable.img_char_striker_1798754243160,
            speedRating = 95,
            armorRating = 76,
            accentHex = 0xFFFF5A36,
        ),
        CharacterOption(
            id = "custom_skin",
            nameKey = "char_custom_name",
            descKey = "char_custom_desc",
            tagKey = "char_custom_tag",
            thumbnailRes = R.drawable.img_char_voxel_1798754242420,
            speedRating = 88,
            armorRating = 85,
            accentHex = 0xFF00E5FF,
        ),
    )

    val maps: List<GameMapOption> = listOf(
        GameMapOption("city", "map_city", "map_city_desc"),
        GameMapOption("desert", "map_desert", "map_desert_desc"),
        GameMapOption("factory", "map_factory", "map_factory_desc"),
    )

    val modes: List<GameModeOption> = listOf(
        GameModeOption("deathmatch", "mode_deathmatch", "mode_deathmatch_desc", true),
        GameModeOption("capture", "mode_capture", "mode_capture_desc", true),
        GameModeOption("defuse", "mode_defuse", "mode_defuse_desc", true),
        GameModeOption("survival", "mode_survival", "mode_survival_desc", false),
    )

    val languages: List<Pair<String, String>> = listOf(
        "ar" to "العربية",
        "en" to "English",
        "zh" to "中文",
        "es" to "Español",
        "ru" to "Русский",
        "fr" to "Français",
        "tr" to "Türkçe",
    )

    val weaponsList: List<String> = listOf("pistol", "rifle", "smg", "sniper", "launcher")
}
