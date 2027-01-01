package com.example.ui

import android.annotation.SuppressLint
import android.content.Intent
import android.net.Uri
import android.webkit.JavascriptInterface
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.viewinterop.AndroidView
import com.example.data.MatchLaunchConfig
import com.example.data.MatchRoom
import com.example.data.PlayerProfile
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.io.ByteArrayInputStream

private const val VIRTUAL_ORIGIN = "https://battlepulse.local"

@SuppressLint("SetJavaScriptEnabled")
@Composable
fun GameWebViewScreen(
    launchConfig: MatchLaunchConfig,
    profile: PlayerProfile,
    activeRoom: MatchRoom?,
    viewModel: GameViewModel,
    onExit: () -> Unit,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var webViewRef by remember { mutableStateOf<WebView?>(null) }
    var fileUploadCallback by remember { mutableStateOf<ValueCallback<Array<Uri>>?>(null) }

    val filePickerLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.OpenDocument()
    ) { uri ->
        val cb = fileUploadCallback
        fileUploadCallback = null
        if (cb != null) {
            cb.onReceiveValue(if (uri != null) arrayOf(uri) else null)
        }
    }

    BackHandler {
        onExit()
    }

    // Push real-time Firestore room updates into Three.js engine
    LaunchedEffect(activeRoom) {
        if (activeRoom != null && launchConfig.isOnline) {
            val roomJson = JSONObject().apply {
                put("roomCode", activeRoom.roomCode)
                put("status", activeRoom.status)
                put("blueScore", activeRoom.blueScore)
                put("redScore", activeRoom.redScore)
                put("timeRemainingSec", activeRoom.timeRemainingSec)
                put("winnerTeam", activeRoom.winnerTeam)
                val rosterJson = JSONObject()
                activeRoom.roster.forEach { (uid, map) ->
                    rosterJson.put(uid, JSONObject(map))
                }
                put("roster", rosterJson)
            }.toString()
            webViewRef?.evaluateJavascript(
                "window.BattlePulseBridge && window.BattlePulseBridge.onRoomUpdate(${JSONObject.quote(roomJson)});",
                null
            )
        }
    }

    val bridge = remember(launchConfig, profile.userId) {
        object {
            @JavascriptInterface
            fun requestInitialConfig() {
                scope.launch {
                    val cfgJson = JSONObject().apply {
                        put("isOnline", launchConfig.isOnline)
                        put("roomCode", launchConfig.roomCode)
                        put("mapId", launchConfig.mapId)
                        put("modeId", launchConfig.modeId)
                        put("characterId", if (launchConfig.characterId == "custom_glb") "voxel" else launchConfig.characterId)
                        put("playerTeam", launchConfig.playerTeam)
                        put("playerName", profile.displayName)
                        put("isHost", launchConfig.isHost)
                        put("language", profile.language)
                        put("quality", profile.quality)
                        put("sensitivity", profile.sensitivity)
                        put("autoAim", profile.autoAim)
                        put("soundEnabled", profile.soundEnabled)
                        put("darkTheme", profile.darkTheme)
                        put("controlMode", profile.controlMode)
                        put("cameraMode", launchConfig.cameraMode)
                        put("renderStyle", launchConfig.renderStyle)
                        put("targetScore", launchConfig.targetScore)
                        put("botDifficulty", launchConfig.botDifficulty)
                        put("botCount", launchConfig.botCount)
                        put("myUid", profile.userId)
                        put("savedSkins", viewModel.buildSkinsJsonForWeb())
                        put("activeSkinId", viewModel.activeSkinId.value)
                    }.toString()

                    webViewRef?.post {
                        webViewRef?.evaluateJavascript(
                            "window.BattlePulseBridge && window.BattlePulseBridge.configureAndStart(${JSONObject.quote(cfgJson)});",
                            null
                        )
                    }
                }
            }

            @JavascriptInterface
            fun saveDisplayName(name: String) {
                viewModel.updateDisplayName(name)
            }

            @JavascriptInterface
            fun saveSkinFromWeb(id: String, name: String, dataUrl: String, thumbUrl: String) {
                viewModel.saveSkinFromWeb(id, name, dataUrl, thumbUrl)
            }

            @JavascriptInterface
            fun selectActiveSkin(skinId: String) {
                viewModel.selectActiveSkin(skinId)
            }

            @JavascriptInterface
            fun deleteSkin(skinId: String) {
                viewModel.deleteSkin(skinId)
            }

            @JavascriptInterface
            fun saveCharacterSelection(characterId: String) {
                viewModel.selectCharacter(characterId)
            }

            @JavascriptInterface
            fun saveCameraMode(mode: String) {
                if (mode == "fps" || mode == "tpp") {
                    viewModel.updateSettings(mapOf("cameraMode" to mode))
                }
            }

            @JavascriptInterface
            fun saveRenderStyle(style: String) {
                if (style == "3d" || style == "2d") {
                    viewModel.updateSettings(mapOf("renderStyle" to style))
                }
            }

            @JavascriptInterface
            fun saveQuality(quality: String) {
                if (quality in listOf("low", "medium", "high", "ultra")) {
                    viewModel.updateSettings(mapOf("quality" to quality))
                }
            }

            @JavascriptInterface
            fun syncRoomPlayer(
                roomCode: String,
                playerStateJson: String,
                flagOwner: String,
                bombState: String,
                timeRemainingSec: Long,
            ) {
                try {
                    val obj = JSONObject(playerStateJson)
                    val stateMap = mutableMapOf<String, Any>()
                    obj.keys().forEach { key ->
                        val v = obj.get(key)
                        stateMap[key] = when (v) {
                            is Int -> v.toLong()
                            is Long -> v
                            is Double -> v
                            is Boolean -> v
                            else -> v.toString()
                        }
                    }
                    viewModel.syncOnlinePlayerState(roomCode, stateMap, flagOwner, bombState, timeRemainingSec)
                } catch (_: Exception) {
                }
            }

            @JavascriptInterface
            fun onMatchEnded(
                kills: Long,
                deaths: Long,
                headshots: Long,
                won: Boolean,
                winnerTeam: String,
                blueScore: Long,
                redScore: Long,
            ) {
                viewModel.onMatchEnded(kills, deaths, headshots, won, winnerTeam, blueScore, redScore)
            }

            @JavascriptInterface
            fun exitMatch() {
                webViewRef?.post { onExit() }
            }
        }
    }

    DisposableEffect(Unit) {
        onDispose {
            webViewRef?.destroy()
            webViewRef = null
        }
    }

    AndroidView(
        modifier = Modifier.fillMaxSize(),
        factory = { ctx ->
            WebView(ctx).apply {
                webViewRef = this
                settings.javaScriptEnabled = true
                settings.domStorageEnabled = true
                settings.mediaPlaybackRequiresUserGesture = false
                settings.cacheMode = WebSettings.LOAD_DEFAULT
                settings.useWideViewPort = true
                settings.loadWithOverviewMode = true
                addJavascriptInterface(bridge, "AndroidBridge")

                webViewClient = object : WebViewClient() {
                    override fun shouldInterceptRequest(
                        view: WebView?,
                        request: WebResourceRequest?,
                    ): WebResourceResponse? {
                        val url = request?.url ?: return null
                        val urlStr = url.toString()
                        if (urlStr.startsWith("$VIRTUAL_ORIGIN/sprites/")) {
                            val name = url.lastPathSegment?.substringBeforeLast('.') ?: return null
                            val resId = when (name) {
                                "voxel", "custom_skin" -> com.example.R.drawable.img_char_voxel_1798754242420
                                "soldier" -> com.example.R.drawable.img_char_soldier_1798754242930
                                "robot" -> com.example.R.drawable.img_char_robot_1798754244115
                                "striker" -> com.example.R.drawable.img_char_striker_1798754243160
                                else -> com.example.R.drawable.img_char_voxel_1798754242420
                            }
                            return try {
                                val stream = context.resources.openRawResource(resId)
                                WebResourceResponse("image/jpeg", "UTF-8", stream)
                            } catch (_: Exception) {
                                WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", emptyMap(), ByteArrayInputStream(ByteArray(0)))
                            }
                        }
                        if (urlStr.startsWith("$VIRTUAL_ORIGIN/web/")) {
                            val assetPath = url.path?.removePrefix("/") ?: return null
                            return try {
                                val stream = context.assets.open(assetPath)
                                val mime = when {
                                    assetPath.endsWith(".html") -> "text/html"
                                    assetPath.endsWith(".js") -> "text/javascript"
                                    assetPath.endsWith(".css") -> "text/css"
                                    assetPath.endsWith(".png") -> "image/png"
                                    assetPath.endsWith(".jpg") -> "image/jpeg"
                                    else -> "application/octet-stream"
                                }
                                WebResourceResponse(mime, "UTF-8", stream)
                            } catch (_: Exception) {
                                WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", emptyMap(), ByteArrayInputStream(ByteArray(0)))
                            }
                        }
                        return super.shouldInterceptRequest(view, request)
                    }

                    override fun shouldOverrideUrlLoading(
                        view: WebView?,
                        request: WebResourceRequest?,
                    ): Boolean {
                        val u = request?.url ?: return false
                        if (u.toString().startsWith(VIRTUAL_ORIGIN)) return false
                        // Open YouTube / external links in system browser safely
                        try {
                            ctx.startActivity(Intent(Intent.ACTION_VIEW, u))
                        } catch (_: Exception) {
                        }
                        return true
                    }
                }

                webChromeClient = object : WebChromeClient() {
                    override fun onShowFileChooser(
                        webView: WebView?,
                        filePathCallback: ValueCallback<Array<Uri>>?,
                        fileChooserParams: FileChooserParams?,
                    ): Boolean {
                        fileUploadCallback?.onReceiveValue(null)
                        fileUploadCallback = filePathCallback
                        filePickerLauncher.launch(arrayOf("*/*"))
                        return true
                    }
                }

                loadUrl("$VIRTUAL_ORIGIN/web/index.html")
            }
        },
    )
}
