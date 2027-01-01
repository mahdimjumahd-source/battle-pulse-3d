package com.example.ui

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Rect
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
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File

sealed interface UiState<out T> {
    data object Loading : UiState<Nothing>
    data class Success<T>(val data: T) : UiState<T>
    data class Error(val message: String) : UiState<Nothing>
}

data class SavedSkinItem(
    val id: String,
    val name: String,
    val dataUrl: String,
    val thumbUrl: String,
    val width: Int = 64,
    val height: Int = 64,
)

class GameViewModel(
    private val repository: GameRepository,
    val currentUserId: String,
    private val initialDisplayName: String,
    private val filesDir: File,
) : ViewModel() {

    private val skinsDir = File(filesDir, SKINS_DIR_NAME).apply { mkdirs() }
    private val skinsMetaFile = File(skinsDir, SKINS_META_FILE)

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

    private val _savedSkins = MutableStateFlow<List<SavedSkinItem>>(emptyList())
    val savedSkins: StateFlow<List<SavedSkinItem>> = _savedSkins.asStateFlow()

    private val _activeSkinId = MutableStateFlow("")
    val activeSkinId: StateFlow<String> = _activeSkinId.asStateFlow()

    val profileState: StateFlow<UiState<PlayerProfile>> =
        repository.observePlayerProfile(currentUserId)
            .map<PlayerProfile?, UiState<PlayerProfile>> { profile ->
                if (profile != null) {
                    val migrated = if (profile.selectedCharacter == "custom_glb") {
                        profile.copy(selectedCharacter = "voxel")
                    } else profile
                    UiState.Success(migrated)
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
            loadSkinsFromDisk()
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

    fun updateDisplayName(rawName: String, onDone: ((Boolean) -> Unit)? = null) {
        val clean = rawName.trim().replace(Regex("\\s+"), " ")
        if (clean.isEmpty() || clean.length > 20 || !USERNAME_REGEX.matches(clean)) {
            _statusMessage.value = "الاسم يجب أن يكون 1–20 حرفاً بدون رموز غريبة"
            onDone?.invoke(false)
            return
        }
        viewModelScope.launch {
            val res = repository.updateProfileFields(mapOf("displayName" to clean))
            val code = _activeRoomCode.value
            if (!code.isNullOrBlank()) {
                repository.updateMyDisplayNameInRoom(code, clean)
            }
            if (res.isSuccess) {
                _statusMessage.value = "تم حفظ الاسم ✓"
                onDone?.invoke(true)
            } else {
                _statusMessage.value = res.exceptionOrNull()?.message
                onDone?.invoke(false)
            }
        }
    }

    fun selectCharacter(characterId: String) {
        val safeId = if (characterId == "custom_glb") "voxel" else characterId
        viewModelScope.launch {
            val res = repository.updateProfileFields(mapOf("selectedCharacter" to safeId))
            val code = _activeRoomCode.value
            if (!code.isNullOrBlank()) {
                repository.updateMyCharacterInRoom(code, safeId)
            }
            if (res.isFailure) {
                _statusMessage.value = res.exceptionOrNull()?.message
            }
        }
    }

    // === Minecraft PNG Skins Manager (up to 5 skins) ===
    private suspend fun loadSkinsFromDisk() = withContext(Dispatchers.IO) {
        try {
            if (!skinsMetaFile.exists()) return@withContext
            val root = JSONObject(skinsMetaFile.readText())
            val active = root.optString("activeSkinId", "")
            val arr = root.optJSONArray("skins") ?: JSONArray()
            val items = mutableListOf<SavedSkinItem>()
            for (i in 0 until minOf(arr.length(), MAX_SAVED_SKINS)) {
                val obj = arr.optJSONObject(i) ?: continue
                val id = obj.optString("id")
                val name = obj.optString("name", "Skin")
                val width = obj.optInt("width", 64)
                val height = obj.optInt("height", 64)
                val pngFile = File(skinsDir, "$id.png")
                val thumbFile = File(skinsDir, "${id}_thumb.png")
                if (!pngFile.exists()) continue
                val dataUrl = "data:image/png;base64," + Base64.encodeToString(pngFile.readBytes(), Base64.NO_WRAP)
                val thumbUrl = if (thumbFile.exists()) {
                    "data:image/png;base64," + Base64.encodeToString(thumbFile.readBytes(), Base64.NO_WRAP)
                } else dataUrl
                items.add(SavedSkinItem(id, name, dataUrl, thumbUrl, width, height))
            }
            _savedSkins.value = items
            _activeSkinId.value = if (items.any { it.id == active }) active else items.firstOrNull()?.id.orEmpty()
        } catch (e: Exception) {
            Log.w(TAG, "Failed to load skins from disk", e)
        }
    }

    private suspend fun persistSkinsMeta(items: List<SavedSkinItem>, activeId: String) = withContext(Dispatchers.IO) {
        val arr = JSONArray()
        items.take(MAX_SAVED_SKINS).forEach { s ->
            arr.put(JSONObject().apply {
                put("id", s.id)
                put("name", s.name)
                put("width", s.width)
                put("height", s.height)
            })
        }
        val root = JSONObject().apply {
            put("activeSkinId", activeId)
            put("skins", arr)
        }
        skinsMetaFile.writeText(root.toString())
    }

    private fun buildFaceThumbnailPng(bmp: Bitmap): ByteArray {
        val out = Bitmap.createBitmap(64, 64, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(out)
        canvas.drawColor(Color.parseColor("#10192B"))
        val scale = (bmp.width / 64f).coerceAtLeast(1f)
        val paint = Paint().apply { isFilterBitmap = false }
        val headSrc = Rect(
            (8 * scale).toInt(),
            (8 * scale).toInt(),
            (16 * scale).toInt().coerceAtMost(bmp.width),
            (16 * scale).toInt().coerceAtMost(bmp.height),
        )
        canvas.drawBitmap(bmp, headSrc, Rect(6, 6, 58, 58), paint)
        val hatX = (40 * scale).toInt()
        val hatEndX = (48 * scale).toInt()
        if (hatEndX <= bmp.width && (16 * scale).toInt() <= bmp.height) {
            val hatSrc = Rect(hatX, (8 * scale).toInt(), hatEndX, (16 * scale).toInt())
            canvas.drawBitmap(bmp, hatSrc, Rect(2, 2, 62, 62), paint)
        }
        val baos = ByteArrayOutputStream()
        out.compress(Bitmap.CompressFormat.PNG, 100, baos)
        out.recycle()
        return baos.toByteArray()
    }

    fun importSkinFromUri(context: Context, uri: Uri, skinName: String) {
        viewModelScope.launch {
            try {
                val created = withContext(Dispatchers.IO) {
                    val bytes = context.contentResolver.openInputStream(uri)?.use { it.readBytes() }
                        ?: return@withContext null
                    if (bytes.isEmpty() || bytes.size > MAX_SKIN_BYTES) return@withContext null
                    val bmp = BitmapFactory.decodeByteArray(bytes, 0, bytes.size) ?: return@withContext null
                    val width = bmp.width
                    val height = bmp.height
                    val thumbBytes = buildFaceThumbnailPng(bmp)
                    // Normalize saved PNG bytes
                    val pngStream = ByteArrayOutputStream()
                    bmp.compress(Bitmap.CompressFormat.PNG, 100, pngStream)
                    val pngBytes = pngStream.toByteArray()
                    bmp.recycle()

                    val id = "skin_${System.currentTimeMillis()}"
                    File(skinsDir, "$id.png").writeBytes(pngBytes)
                    File(skinsDir, "${id}_thumb.png").writeBytes(thumbBytes)

                    val cleanName = skinName.trim().take(20).ifBlank { "Skin ${_savedSkins.value.size + 1}" }
                    SavedSkinItem(
                        id = id,
                        name = cleanName,
                        dataUrl = "data:image/png;base64," + Base64.encodeToString(pngBytes, Base64.NO_WRAP),
                        thumbUrl = "data:image/png;base64," + Base64.encodeToString(thumbBytes, Base64.NO_WRAP),
                        width = width,
                        height = height,
                    )
                }
                if (created != null) {
                    val nextList = (listOf(created) + _savedSkins.value).take(MAX_SAVED_SKINS)
                    // Delete evicted skin files
                    val keepIds = nextList.map { it.id }.toSet()
                    _savedSkins.value.filter { it.id !in keepIds }.forEach { old ->
                        File(skinsDir, "${old.id}.png").delete()
                        File(skinsDir, "${old.id}_thumb.png").delete()
                    }
                    _savedSkins.value = nextList
                    _activeSkinId.value = created.id
                    persistSkinsMeta(nextList, created.id)
                    selectCharacter("custom_skin")
                    _statusMessage.value = "✓ ${created.name}"
                } else {
                    _statusMessage.value = "صورة PNG غير صالحة أو حجمها كبير جداً"
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                _statusMessage.value = e.localizedMessage ?: "تعذّر حفظ السكن"
            }
        }
    }

    fun saveSkinFromWeb(id: String, name: String, dataUrl: String, thumbUrl: String) {
        viewModelScope.launch {
            try {
                val created = withContext(Dispatchers.IO) {
                    val cleanB64 = dataUrl.substringAfter("base64,", "")
                    if (cleanB64.isEmpty()) return@withContext null
                    val bytes = Base64.decode(cleanB64, Base64.DEFAULT)
                    val thumbB64 = thumbUrl.substringAfter("base64,", cleanB64)
                    val thumbBytes = Base64.decode(thumbB64, Base64.DEFAULT)
                    val safeId = id.replace(Regex("[^a-zA-Z0-9_\\-]"), "").ifBlank { "skin_${System.currentTimeMillis()}" }
                    File(skinsDir, "$safeId.png").writeBytes(bytes)
                    File(skinsDir, "${safeId}_thumb.png").writeBytes(thumbBytes)
                    val bmp = BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
                    val w = bmp?.width ?: 64
                    val h = bmp?.height ?: 64
                    bmp?.recycle()
                    SavedSkinItem(safeId, name.trim().take(20).ifBlank { "Skin" }, dataUrl, thumbUrl, w, h)
                } ?: return@launch
                val nextList = (listOf(created) + _savedSkins.value.filter { it.id != created.id }).take(MAX_SAVED_SKINS)
                _savedSkins.value = nextList
                _activeSkinId.value = created.id
                persistSkinsMeta(nextList, created.id)
                selectCharacter("custom_skin")
            } catch (e: Exception) {
                Log.w(TAG, "saveSkinFromWeb failed", e)
            }
        }
    }

    fun selectActiveSkin(skinId: String) {
        if (_savedSkins.value.none { it.id == skinId }) return
        _activeSkinId.value = skinId
        viewModelScope.launch {
            persistSkinsMeta(_savedSkins.value, skinId)
            selectCharacter("custom_skin")
        }
    }

    fun deleteSkin(skinId: String) {
        viewModelScope.launch {
            withContext(Dispatchers.IO) {
                File(skinsDir, "$skinId.png").delete()
                File(skinsDir, "${skinId}_thumb.png").delete()
            }
            val next = _savedSkins.value.filter { it.id != skinId }
            val nextActive = if (_activeSkinId.value == skinId) next.firstOrNull()?.id.orEmpty() else _activeSkinId.value
            _savedSkins.value = next
            _activeSkinId.value = nextActive
            persistSkinsMeta(next, nextActive)
            if (next.isEmpty() && currentProfile().selectedCharacter == "custom_skin") {
                selectCharacter("voxel")
            }
        }
    }

    fun buildSkinsJsonForWeb(): JSONArray {
        val arr = JSONArray()
        _savedSkins.value.forEach { s ->
            arr.put(JSONObject().apply {
                put("id", s.id)
                put("name", s.name)
                put("dataUrl", s.dataUrl)
                put("thumbUrl", s.thumbUrl)
                put("width", s.width)
                put("height", s.height)
            })
        }
        return arr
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
        private const val SKINS_DIR_NAME = "skins"
        private const val SKINS_META_FILE = "saved_skins_meta.json"
        private const val MAX_SAVED_SKINS = 5
        private const val MAX_SKIN_BYTES = 5 * 1024 * 1024
        private val USERNAME_REGEX = Regex("^[\\p{L}\\p{N}_\\- ]{1,20}$")
    }
}
