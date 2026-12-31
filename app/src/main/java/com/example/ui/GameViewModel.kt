package com.example.ui

import android.content.Context
import android.net.Uri
import android.util.Base64
import android.util.Log
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.example.data.GameRepository
import com.example.data.MatchLaunchConfig
import com.example.data.MatchRoom
import com.example.data.PlayerProfile
import com.google.firebase.firestore.FirebaseFirestoreException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File

sealed interface UiState<out T> {
    data object Loading : UiState<Nothing>
    data class Success<T>(val data: T) : UiState<T>
    data class Error(val message: String) : UiState<Nothing>
}

class GameViewModel(
    private val repository: GameRepository,
    val currentUserId: String,
    private val initialDisplayName: String,
    private val filesDir: File,
) : ViewModel() {

    private val _statusMessage = MutableStateFlow<String?>(null)
    val statusMessage: StateFlow<String?> = _statusMessage.asStateFlow()

    private val _selectedMapId = MutableStateFlow("city")
    val selectedMapId: StateFlow<String> = _selectedMapId.asStateFlow()

    private val _selectedModeId = MutableStateFlow("deathmatch")
    val selectedModeId: StateFlow<String> = _selectedModeId.asStateFlow()

    private val _activeRoomCode = MutableStateFlow<String?>(null)
    val activeRoomCode: StateFlow<String?> = _activeRoomCode.asStateFlow()

    private val _activeMatch = MutableStateFlow<MatchLaunchConfig?>(null)
    val activeMatch: StateFlow<MatchLaunchConfig?> = _activeMatch.asStateFlow()

    private val _hasCustomGlb = MutableStateFlow(File(filesDir, GLB_FILENAME).exists())
    val hasCustomGlb: StateFlow<Boolean> = _hasCustomGlb.asStateFlow()

    val profileState: StateFlow<UiState<PlayerProfile>> =
        repository.observePlayerProfile(currentUserId)
            .map<PlayerProfile?, UiState<PlayerProfile>> { profile ->
                if (profile != null) {
                    UiState.Success(profile)
                } else {
                    UiState.Success(
                        PlayerProfile(
                            id = currentUserId,
                            userId = currentUserId,
                            displayName = initialDisplayName.ifBlank { "Warrior" },
                        )
                    )
                }
            }
            .catch { error ->
                val firestoreError = generateSequence(error) { it.cause }
                    .filterIsInstance<FirebaseFirestoreException>()
                    .firstOrNull()
                if (firestoreError == null && error is CancellationException) throw error
                val root = firestoreError ?: error
                Log.w(TAG, "Profile observe error", root)
                emit(UiState.Error(root.message ?: "Failed to load profile"))
            }
            .stateIn(
                scope = viewModelScope,
                started = SharingStarted.WhileSubscribed(5000L),
                initialValue = UiState.Loading,
            )

    val myRoomsState: StateFlow<UiState<List<MatchRoom>>> =
        repository.observeMyRooms(currentUserId)
            .map<List<MatchRoom>, UiState<List<MatchRoom>>> { UiState.Success(it) }
            .catch { error ->
                val firestoreError = generateSequence(error) { it.cause }
                    .filterIsInstance<FirebaseFirestoreException>()
                    .firstOrNull()
                if (firestoreError == null && error is CancellationException) throw error
                val root = firestoreError ?: error
                Log.w(TAG, "Rooms list observe error", root)
                emit(UiState.Error(root.message ?: "Failed to load rooms"))
            }
            .stateIn(
                scope = viewModelScope,
                started = SharingStarted.WhileSubscribed(5000L),
                initialValue = UiState.Loading,
            )

    val activeRoomState: StateFlow<MatchRoom?> =
        _activeRoomCode
            .flatMapLatest { code ->
                if (code.isNullOrBlank()) flowOf(null)
                else repository.observeActiveRoom(code).catch { error ->
                    val firestoreError = generateSequence(error) { it.cause }
                        .filterIsInstance<FirebaseFirestoreException>()
                        .firstOrNull()
                    if (firestoreError == null && error is CancellationException) throw error
                    Log.w(TAG, "Active room observe error", firestoreError ?: error)
                    emit(null)
                }
            }
            .stateIn(
                scope = viewModelScope,
                started = SharingStarted.WhileSubscribed(5000L),
                initialValue = null,
            )

    init {
        viewModelScope.launch {
            repository.ensurePlayerProfile(initialDisplayName)
        }
    }

    fun currentProfile(): PlayerProfile =
        (profileState.value as? UiState.Success)?.data
            ?: PlayerProfile(
                id = currentUserId,
                userId = currentUserId,
                displayName = initialDisplayName.ifBlank { "Warrior" },
            )

    fun clearStatusMessage() {
        _statusMessage.value = null
    }

    fun setSelectedMap(mapId: String) {
        _selectedMapId.value = mapId
    }

    fun setSelectedMode(modeId: String) {
        _selectedModeId.value = modeId
    }

    fun updateSettings(patch: Map<String, Any>) {
        viewModelScope.launch {
            val res = repository.updateProfileFields(patch)
            if (res.isFailure) {
                _statusMessage.value = res.exceptionOrNull()?.message
            }
        }
    }

    fun selectCharacter(characterId: String) {
        viewModelScope.launch {
            val res = repository.updateProfileFields(mapOf("selectedCharacter" to characterId))
            val code = _activeRoomCode.value
            if (!code.isNullOrBlank()) {
                repository.updateMyCharacterInRoom(code, characterId)
            }
            if (res.isFailure) {
                _statusMessage.value = res.exceptionOrNull()?.message
            }
        }
    }

    fun importGlbFromUri(context: Context, uri: Uri) {
        viewModelScope.launch {
            try {
                val ok = withContext(Dispatchers.IO) {
                    val bytes = context.contentResolver.openInputStream(uri)?.use { it.readBytes() }
                        ?: return@withContext false
                    if (bytes.isEmpty() || bytes.size > MAX_GLB_BYTES) return@withContext false
                    File(filesDir, GLB_FILENAME).writeBytes(bytes)
                    true
                }
                if (ok) {
                    _hasCustomGlb.value = true
                    selectCharacter("custom_glb")
                    _statusMessage.value = "GLB ✓"
                } else {
                    _statusMessage.value = "Invalid or oversized GLB file (max 15MB)"
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                _statusMessage.value = e.localizedMessage ?: "Failed to import GLB"
            }
        }
    }

    suspend fun readCustomGlbBase64(): String? = withContext(Dispatchers.IO) {
        val f = File(filesDir, GLB_FILENAME)
        if (!f.exists() || f.length() == 0L) null
        else Base64.encodeToString(f.readBytes(), Base64.NO_WRAP)
    }

    fun launchSoloMatch() {
        val profile = currentProfile()
        _activeMatch.value = MatchLaunchConfig(
            isOnline = false,
            roomCode = "",
            mapId = _selectedMapId.value,
            modeId = _selectedModeId.value,
            characterId = profile.selectedCharacter,
            playerTeam = "blue",
            isHost = true,
            cameraMode = profile.cameraMode,
            renderStyle = profile.renderStyle,
            targetScore = profile.targetScore.toInt().let { if (it in listOf(20, 35, 50)) it else 35 },
            botDifficulty = profile.botDifficulty,
            botCount = profile.botCount.toInt().coerceIn(5, 10),
        )
    }

    fun launchOnlineMatch(room: MatchRoom) {
        val profile = currentProfile()
        val myEntry = room.parsedRoster().firstOrNull { it.uid == currentUserId }
        _activeMatch.value = MatchLaunchConfig(
            isOnline = true,
            roomCode = room.roomCode,
            mapId = room.mapId,
            modeId = room.modeId,
            characterId = profile.selectedCharacter,
            playerTeam = myEntry?.team ?: "blue",
            isHost = room.hostId == currentUserId,
            cameraMode = profile.cameraMode,
            renderStyle = profile.renderStyle,
            targetScore = room.targetScore.toInt().let { if (it in listOf(20, 35, 50)) it else 35 },
            botDifficulty = "normal",
            botCount = 0,
        )
    }

    fun exitMatch() {
        _activeMatch.value = null
    }

    fun createOnlineRoom(mapId: String, modeId: String, maxPlayers: Int, targetScore: Int = 35) {
        val profile = currentProfile()
        viewModelScope.launch {
            val res = repository.createRoom(profile, mapId, modeId, profile.language, maxPlayers, targetScore)
            res.onSuccess { code ->
                _activeRoomCode.value = code
            }.onFailure { e ->
                _statusMessage.value = e.localizedMessage ?: "Failed to create room"
            }
        }
    }

    fun joinOnlineRoom(roomCode: String) {
        val profile = currentProfile()
        val clean = roomCode.uppercase().trim()
        viewModelScope.launch {
            val res = repository.joinRoom(profile, clean)
            res.onSuccess {
                _activeRoomCode.value = clean
            }.onFailure { e ->
                _statusMessage.value = e.localizedMessage ?: "Failed to join room"
            }
        }
    }

    fun selectActiveRoom(roomCode: String) {
        _activeRoomCode.value = roomCode
    }

    fun startOnlineMatch(room: MatchRoom) {
        viewModelScope.launch {
            val res = repository.startRoomMatch(room.roomCode)
            res.onSuccess {
                launchOnlineMatch(room.copy(status = "playing"))
            }.onFailure { e ->
                _statusMessage.value = e.localizedMessage ?: "Failed to start match"
            }
        }
    }

    fun leaveOnlineRoom(room: MatchRoom) {
        viewModelScope.launch {
            repository.leaveRoom(room)
            _activeRoomCode.value = null
        }
    }

    fun syncOnlinePlayerState(
        roomCode: String,
        playerState: Map<String, Any>,
        flagOwnerTeam: String,
        bombState: String,
        timeRemainingSec: Long,
    ) {
        viewModelScope.launch {
            repository.syncPlayerState(
                roomCode = roomCode,
                playerState = playerState,
                flagOwnerTeam = flagOwnerTeam,
                bombState = bombState,
                timeRemainingSec = timeRemainingSec,
            )
        }
    }

    fun onMatchEnded(
        kills: Long,
        deaths: Long,
        headshots: Long,
        won: Boolean,
        winnerTeam: String,
        blueScore: Long,
        redScore: Long,
    ) {
        val profile = currentProfile()
        val match = _activeMatch.value
        viewModelScope.launch {
            repository.recordMatchResult(profile, kills, deaths, headshots, won)
            if (match != null && match.isOnline && match.isHost && match.roomCode.isNotBlank()) {
                repository.finishRoomMatch(match.roomCode, winnerTeam, blueScore, redScore)
            }
        }
    }

    companion object {
        private const val TAG = "GameVM"
        private const val GLB_FILENAME = "custom_character.glb"
        private const val MAX_GLB_BYTES = 15 * 1024 * 1024
    }
}
