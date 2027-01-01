package com.example.data

import android.content.Context
import com.example.R
import com.google.firebase.Firebase
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.auth.auth
import com.google.firebase.firestore.DocumentSnapshot
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.FirebaseFirestoreException
import com.google.firebase.firestore.snapshots
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.tasks.await
import kotlin.random.Random

class GameRepository(
    private val db: FirebaseFirestore,
    private val auth: FirebaseAuth = Firebase.auth,
) {
    constructor(context: Context) : this(
        FirebaseFirestore.getInstance(
            context.applicationContext.getString(R.string.firestore_database_id)
        )
    )

    private fun requireUserId(): String =
        auth.currentUser?.uid
            ?: throw IllegalStateException("User must be signed in with Google before accessing Firestore.")

    fun observePlayerProfile(userId: String): Flow<PlayerProfile?> {
        val docRef = db.collection("players").document(userId)
        return docRef.snapshots()
            .map { snapshot ->
                if (snapshot.exists()) {
                    snapshot.toObject(
                        PlayerProfile::class.java,
                        DocumentSnapshot.ServerTimestampBehavior.ESTIMATE
                    )
                } else {
                    null
                }
            }
            .catch { error ->
                val firestoreError = generateSequence(error) { it.cause }
                    .filterIsInstance<FirebaseFirestoreException>()
                    .firstOrNull()
                if (firestoreError == null && error is CancellationException) throw error
                val exceptionToLog = firestoreError ?: (error as? Exception)
                if (exceptionToLog != null && auth.currentUser?.uid == userId) {
                    handleFirestoreError(exceptionToLog, OperationType.GET, docRef.path)
                }
                throw error
            }
    }

    suspend fun ensurePlayerProfile(displayName: String): Result<Unit> {
        var path = "players/${auth.currentUser?.uid ?: "unauth"}"
        return try {
            val uid = requireUserId()
            val docRef = db.collection("players").document(uid)
            path = docRef.path
            val snapshot = docRef.get().await()
            if (!snapshot.exists()) {
                val safeName = displayName.trim().ifBlank { "Warrior" }.take(40)
                val payload = mapOf(
                    "userId" to uid,
                    "displayName" to safeName,
                    "selectedCharacter" to "voxel",
                    "level" to 1L,
                    "xp" to 0L,
                    "kills" to 0L,
                    "deaths" to 0L,
                    "wins" to 0L,
                    "matchesPlayed" to 0L,
                    "headshots" to 0L,
                    "unlockedWeapons" to listOf("pistol", "rifle", "smg", "sniper", "launcher"),
                    "unlockedCharacters" to listOf("voxel", "soldier", "robot", "striker", "custom_skin"),
                    "language" to "ar",
                    "quality" to "medium",
                    "sensitivity" to 1.0,
                    "autoAim" to true,
                    "soundEnabled" to true,
                    "darkTheme" to true,
                    "controlMode" to "touch",
                    "cameraMode" to "fps",
                    "renderStyle" to "3d",
                    "targetScore" to 35L,
                    "botDifficulty" to "normal",
                    "botCount" to 6L,
                    "createdAt" to FieldValue.serverTimestamp(),
                    "updatedAt" to FieldValue.serverTimestamp(),
                )
                docRef.set(payload).await()
            }
            Result.success(Unit)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.CREATE, path)
            Result.failure(e)
        }
    }

    suspend fun updateProfileFields(fields: Map<String, Any>): Result<Unit> {
        var path = "players/${auth.currentUser?.uid ?: "unauth"}"
        return try {
            val uid = requireUserId()
            val docRef = db.collection("players").document(uid)
            path = docRef.path
            val safeUpdates = fields.toMutableMap()
            safeUpdates["updatedAt"] = FieldValue.serverTimestamp()
            docRef.update(safeUpdates).await()
            Result.success(Unit)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.UPDATE, path)
            Result.failure(e)
        }
    }

    suspend fun recordMatchResult(
        current: PlayerProfile,
        killsDelta: Long,
        deathsDelta: Long,
        headshotsDelta: Long,
        won: Boolean,
    ): Result<Unit> {
        val xpGain = (killsDelta * 35L) + (headshotsDelta * 15L) + (if (won) 120L else 40L)
        val newXp = current.xp + xpGain
        val newLevel = (1L + (newXp / 250L)).coerceAtMost(999L)
        return updateProfileFields(
            mapOf(
                "kills" to (current.kills + killsDelta.coerceAtLeast(0L)),
                "deaths" to (current.deaths + deathsDelta.coerceAtLeast(0L)),
                "headshots" to (current.headshots + headshotsDelta.coerceAtLeast(0L)),
                "wins" to (current.wins + if (won) 1L else 0L),
                "matchesPlayed" to (current.matchesPlayed + 1L),
                "xp" to newXp,
                "level" to newLevel,
            )
        )
    }

    fun observeActiveRoom(roomCode: String): Flow<MatchRoom?> {
        val cleanCode = roomCode.uppercase().trim()
        val docRef = db.collection("rooms").document(cleanCode)
        return docRef.snapshots()
            .map { snapshot ->
                if (snapshot.exists()) {
                    snapshot.toObject(
                        MatchRoom::class.java,
                        DocumentSnapshot.ServerTimestampBehavior.ESTIMATE
                    )
                } else {
                    null
                }
            }
            .catch { error ->
                val firestoreError = generateSequence(error) { it.cause }
                    .filterIsInstance<FirebaseFirestoreException>()
                    .firstOrNull()
                if (firestoreError == null && error is CancellationException) throw error
                val exceptionToLog = firestoreError ?: (error as? Exception)
                if (exceptionToLog != null && auth.currentUser != null) {
                    handleFirestoreError(exceptionToLog, OperationType.GET, docRef.path)
                }
                throw error
            }
    }

    fun observeMyRooms(userId: String): Flow<List<MatchRoom>> {
        val query = db.collection("rooms")
            .whereArrayContains("memberUids", userId)
        return query.snapshots()
            .map { snap ->
                snap.toObjects(
                    MatchRoom::class.java,
                    DocumentSnapshot.ServerTimestampBehavior.ESTIMATE
                ).sortedByDescending { it.updatedAt?.seconds ?: 0L }
            }
            .catch { error ->
                val firestoreError = generateSequence(error) { it.cause }
                    .filterIsInstance<FirebaseFirestoreException>()
                    .firstOrNull()
                if (firestoreError == null && error is CancellationException) throw error
                val exceptionToLog = firestoreError ?: (error as? Exception)
                if (exceptionToLog != null && auth.currentUser?.uid == userId) {
                    handleFirestoreError(exceptionToLog, OperationType.LIST, "rooms")
                }
                throw error
            }
    }

    suspend fun createRoom(
        profile: PlayerProfile,
        mapId: String,
        modeId: String,
        language: String,
        maxPlayers: Int,
        targetScore: Int = 35,
    ): Result<String> {
        val chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
        val roomCode = (1..6).map { chars[Random.nextInt(chars.length)] }.joinToString("")
        val path = "rooms/$roomCode"
        return try {
            val uid = requireUserId()
            val safeMax = maxPlayers.coerceIn(2, 10).toLong()
            val safeTarget = if (targetScore in listOf(20, 35, 50)) targetScore.toLong() else 35L
            val safeMode = if (modeId == "survival") "deathmatch" else modeId
            val playerMap = mapOf(
                "name" to profile.displayName.take(40),
                "characterId" to profile.selectedCharacter,
                "team" to "blue",
                "weaponId" to "rifle",
                "x" to -14.0,
                "y" to 0.0,
                "z" to -14.0,
                "ry" to 0.0,
                "hp" to 100L,
                "kills" to 0L,
                "deaths" to 0L,
                "alive" to true,
                "crouching" to false,
                "firing" to false,
            )
            val payload = mapOf(
                "hostId" to uid,
                "hostName" to profile.displayName.take(40),
                "status" to "waiting",
                "mapId" to mapId,
                "modeId" to safeMode,
                "language" to language,
                "maxPlayers" to safeMax,
                "playerCount" to 1L,
                "targetScore" to safeTarget,
                "memberUids" to listOf(uid),
                "roster" to mapOf(uid to playerMap),
                "events" to emptyList<Map<String, Any>>(),
                "blueScore" to 0L,
                "redScore" to 0L,
                "flagOwnerTeam" to "none",
                "bombState" to "idle",
                "timeRemainingSec" to 300L,
                "winnerTeam" to "none",
                "createdAt" to FieldValue.serverTimestamp(),
                "updatedAt" to FieldValue.serverTimestamp(),
            )
            db.collection("rooms").document(roomCode).set(payload).await()
            Result.success(roomCode)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.CREATE, path)
            Result.failure(e)
        }
    }

    suspend fun joinRoom(profile: PlayerProfile, rawRoomCode: String): Result<MatchRoom> {
        val roomCode = rawRoomCode.uppercase().trim()
        val path = "rooms/$roomCode"
        return try {
            val uid = requireUserId()
            require(roomCode.matches(Regex("^[A-Z0-9]{6}$"))) {
                "Room code must be 6 uppercase letters/digits"
            }
            val docRef = db.collection("rooms").document(roomCode)
            val snap = docRef.get().await()
            if (!snap.exists()) {
                return Result.failure(IllegalArgumentException("Room $roomCode not found"))
            }
            val room = snap.toObject(
                MatchRoom::class.java,
                DocumentSnapshot.ServerTimestampBehavior.ESTIMATE
            ) ?: return Result.failure(IllegalStateException("Invalid room data"))

            if (uid in room.memberUids) {
                return Result.success(room)
            }
            if (room.status != "waiting") {
                return Result.failure(IllegalStateException("Match already started or finished"))
            }
            if (room.playerCount >= room.maxPlayers) {
                return Result.failure(IllegalStateException("Room is full"))
            }

            val parsed = room.parsedRoster()
            val blueCount = parsed.count { it.team == "blue" }
            val redCount = parsed.count { it.team == "red" }
            val assignedTeam = if (blueCount <= redCount) "blue" else "red"
            val spawnX = if (assignedTeam == "blue") -14.0 else 14.0
            val spawnZ = if (assignedTeam == "blue") -14.0 else 14.0

            val newMembers = room.memberUids + uid
            val playerMap = mapOf(
                "name" to profile.displayName.take(40),
                "characterId" to profile.selectedCharacter,
                "team" to assignedTeam,
                "weaponId" to "rifle",
                "x" to spawnX,
                "y" to 0.0,
                "z" to spawnZ,
                "ry" to if (assignedTeam == "blue") 0.0 else 3.14,
                "hp" to 100L,
                "kills" to 0L,
                "deaths" to 0L,
                "alive" to true,
                "crouching" to false,
                "firing" to false,
            )

            docRef.update(
                mapOf(
                    "memberUids" to newMembers,
                    "playerCount" to newMembers.size.toLong(),
                    "roster.$uid" to playerMap,
                    "updatedAt" to FieldValue.serverTimestamp(),
                )
            ).await()

            Result.success(room.copy(roomCode = roomCode, memberUids = newMembers, playerCount = newMembers.size.toLong()))
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.UPDATE, path)
            Result.failure(e)
        }
    }

    suspend fun startRoomMatch(roomCode: String): Result<Unit> {
        val path = "rooms/$roomCode"
        return try {
            requireUserId()
            db.collection("rooms").document(roomCode).update(
                mapOf(
                    "status" to "playing",
                    "timeRemainingSec" to 300L,
                    "updatedAt" to FieldValue.serverTimestamp(),
                )
            ).await()
            Result.success(Unit)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.UPDATE, path)
            Result.failure(e)
        }
    }

    suspend fun updateMyCharacterInRoom(roomCode: String, characterId: String): Result<Unit> {
        val path = "rooms/$roomCode"
        return try {
            val uid = requireUserId()
            db.collection("rooms").document(roomCode).update(
                mapOf(
                    "roster.$uid.characterId" to characterId,
                    "updatedAt" to FieldValue.serverTimestamp(),
                )
            ).await()
            Result.success(Unit)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.UPDATE, path)
            Result.failure(e)
        }
    }

    suspend fun updateMyDisplayNameInRoom(roomCode: String, displayName: String): Result<Unit> {
        val path = "rooms/$roomCode"
        return try {
            val uid = requireUserId()
            db.collection("rooms").document(roomCode).update(
                mapOf(
                    "roster.$uid.name" to displayName.take(20),
                    "updatedAt" to FieldValue.serverTimestamp(),
                )
            ).await()
            Result.success(Unit)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.UPDATE, path)
            Result.failure(e)
        }
    }

    suspend fun syncPlayerState(
        roomCode: String,
        playerState: Map<String, Any>,
        blueScoreDelta: Int? = null,
        redScoreDelta: Int? = null,
        flagOwnerTeam: String? = null,
        bombState: String? = null,
        timeRemainingSec: Long? = null,
        events: List<Map<String, Any>>? = null,
    ): Result<Unit> {
        val path = "rooms/$roomCode"
        return try {
            val uid = requireUserId()
            val updates = mutableMapOf<String, Any>(
                "roster.$uid" to playerState,
                "updatedAt" to FieldValue.serverTimestamp(),
            )
            if (blueScoreDelta != null && blueScoreDelta > 0) {
                updates["blueScore"] = FieldValue.increment(blueScoreDelta.toLong())
            }
            if (redScoreDelta != null && redScoreDelta > 0) {
                updates["redScore"] = FieldValue.increment(redScoreDelta.toLong())
            }
            if (flagOwnerTeam != null && flagOwnerTeam in listOf("none", "blue", "red")) {
                updates["flagOwnerTeam"] = flagOwnerTeam
            }
            if (bombState != null && bombState in listOf("idle", "planted", "defused", "exploded")) {
                updates["bombState"] = bombState
            }
            if (timeRemainingSec != null) {
                updates["timeRemainingSec"] = timeRemainingSec.coerceIn(0L, 1800L)
            }
            if (events != null) {
                updates["events"] = events.takeLast(12)
            }
            db.collection("rooms").document(roomCode).update(updates).await()
            Result.success(Unit)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.UPDATE, path)
            Result.failure(e)
        }
    }

    suspend fun finishRoomMatch(roomCode: String, winnerTeam: String, blueScore: Long, redScore: Long): Result<Unit> {
        val path = "rooms/$roomCode"
        return try {
            requireUserId()
            val safeWinner = if (winnerTeam in listOf("blue", "red", "draw")) winnerTeam else "draw"
            db.collection("rooms").document(roomCode).update(
                mapOf(
                    "status" to "finished",
                    "winnerTeam" to safeWinner,
                    "blueScore" to blueScore.coerceIn(0L, 50L),
                    "redScore" to redScore.coerceIn(0L, 50L),
                    "timeRemainingSec" to 0L,
                    "updatedAt" to FieldValue.serverTimestamp(),
                )
            ).await()
            Result.success(Unit)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.UPDATE, path)
            Result.failure(e)
        }
    }

    suspend fun leaveRoom(room: MatchRoom): Result<Unit> {
        val path = "rooms/${room.roomCode}"
        return try {
            val uid = requireUserId()
            val docRef = db.collection("rooms").document(room.roomCode)
            if (uid == room.hostId || room.memberUids.size <= 1) {
                docRef.delete().await()
            } else {
                val remaining = room.memberUids.filter { it != uid }
                val updatedRoster = room.roster.toMutableMap().apply { remove(uid) }
                docRef.update(
                    mapOf(
                        "memberUids" to remaining,
                        "playerCount" to remaining.size.toLong(),
                        "roster" to updatedRoster,
                        "updatedAt" to FieldValue.serverTimestamp(),
                    )
                ).await()
            }
            Result.success(Unit)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.DELETE, path)
            Result.failure(e)
        }
    }
}
