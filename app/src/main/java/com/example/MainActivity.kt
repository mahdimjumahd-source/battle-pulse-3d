package com.example

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Groups
import androidx.compose.material.icons.rounded.Home
import androidx.compose.material.icons.rounded.Person
import androidx.compose.material.icons.rounded.Settings
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationRail
import androidx.compose.material3.NavigationRailItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.credentials.CredentialManager
import androidx.lifecycle.ViewModelProvider.AndroidViewModelFactory.Companion.APPLICATION_KEY
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import com.example.data.GameRepository
import com.example.data.Localization
import com.example.data.PlayerProfile
import com.example.ui.AuthScreen
import com.example.ui.CharactersTab
import com.example.ui.GameViewModel
import com.example.ui.GameWebViewScreen
import com.example.ui.HomeTab
import com.example.ui.OnlineTab
import com.example.ui.SettingsTab
import com.example.ui.UiState
import com.example.ui.signOutUser
import com.example.ui.theme.BattlePulseTheme
import com.google.firebase.Firebase
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.auth.auth
import com.google.firebase.firestore.FirebaseFirestore

private enum class AppTab(val labelKey: String, val icon: ImageVector) {
    HOME("nav_home", Icons.Rounded.Home),
    CHARACTERS("nav_characters", Icons.Rounded.Person),
    ONLINE("nav_online", Icons.Rounded.Groups),
    SETTINGS("nav_settings", Icons.Rounded.Settings),
}

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent {
            BattlePulseRoot()
        }
    }
}

@Composable
private fun BattlePulseRoot() {
    var currentUser by remember { mutableStateOf(Firebase.auth.currentUser) }
    var guestLang by remember { mutableStateOf("ar") }

    DisposableEffect(Unit) {
        val listener = FirebaseAuth.AuthStateListener { auth ->
            currentUser = auth.currentUser
        }
        Firebase.auth.addAuthStateListener(listener)
        onDispose { Firebase.auth.removeAuthStateListener(listener) }
    }

    val user = currentUser
    if (user == null) {
        val direction = if (Localization.isRtl(guestLang)) LayoutDirection.Rtl else LayoutDirection.Ltr
        CompositionLocalProvider(LocalLayoutDirection provides direction) {
            BattlePulseTheme(darkTheme = true) {
                AuthScreen(
                    selectedLanguage = guestLang,
                    onLanguageSelected = { guestLang = it },
                    onAuthSuccess = { currentUser = Firebase.auth.currentUser },
                )
            }
        }
    } else {
        key(user.uid) {
            AuthenticatedBattlePulseApp(
                currentUserId = user.uid,
                displayName = user.displayName ?: "Warrior",
            )
        }
    }
}

@Composable
private fun AuthenticatedBattlePulseApp(
    currentUserId: String,
    displayName: String,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val credentialManager = remember(context) { CredentialManager.create(context) }

    val viewModel: GameViewModel = viewModel(
        key = currentUserId,
        factory = viewModelFactory {
            initializer {
                val app = checkNotNull(this[APPLICATION_KEY]) {
                    "APPLICATION_KEY missing from CreationExtras"
                }
                val databaseId = app.getString(R.string.firestore_database_id)
                val db = FirebaseFirestore.getInstance(databaseId)
                GameViewModel(
                    repository = GameRepository(db),
                    currentUserId = currentUserId,
                    initialDisplayName = displayName,
                    filesDir = app.filesDir,
                )
            }
        },
    )

    val profileState by viewModel.profileState.collectAsStateWithLifecycle()
    val myRoomsState by viewModel.myRoomsState.collectAsStateWithLifecycle()
    val activeRoom by viewModel.activeRoomState.collectAsStateWithLifecycle()
    val activeMatch by viewModel.activeMatch.collectAsStateWithLifecycle()
    val selectedMapId by viewModel.selectedMapId.collectAsStateWithLifecycle()
    val selectedModeId by viewModel.selectedModeId.collectAsStateWithLifecycle()
    val savedSkins by viewModel.savedSkins.collectAsStateWithLifecycle()
    val activeSkinId by viewModel.activeSkinId.collectAsStateWithLifecycle()
    val statusMessage by viewModel.statusMessage.collectAsStateWithLifecycle()

    var currentTab by remember { mutableStateOf(AppTab.HOME) }
    val snackbarHostState = remember { SnackbarHostState() }

    LaunchedEffect(statusMessage) {
        val msg = statusMessage
        if (!msg.isNullOrBlank()) {
            snackbarHostState.showSnackbar(msg)
            viewModel.clearStatusMessage()
        }
    }

    val profile = (profileState as? UiState.Success)?.data
        ?: PlayerProfile(id = currentUserId, userId = currentUserId, displayName = displayName)

    val direction = if (Localization.isRtl(profile.language)) LayoutDirection.Rtl else LayoutDirection.Ltr

    CompositionLocalProvider(LocalLayoutDirection provides direction) {
        BattlePulseTheme(darkTheme = profile.darkTheme) {
            val match = activeMatch
            if (match != null) {
                GameWebViewScreen(
                    launchConfig = match,
                    profile = profile,
                    activeRoom = activeRoom,
                    viewModel = viewModel,
                    onExit = { viewModel.exitMatch() },
                )
                return@BattlePulseTheme
            }

            if (currentTab != AppTab.HOME) {
                BackHandler { currentTab = AppTab.HOME }
            }

            BoxWithConstraints(modifier = Modifier.fillMaxSize()) {
                val useRail = maxWidth >= 600.dp

                Scaffold(
                    contentWindowInsets = WindowInsets.safeDrawing,
                    snackbarHost = { SnackbarHost(snackbarHostState) },
                    bottomBar = {
                        if (!useRail) {
                            NavigationBar(
                                modifier = Modifier.windowInsetsPadding(WindowInsets.navigationBars)
                            ) {
                                AppTab.entries.forEach { tab ->
                                    NavigationBarItem(
                                        selected = currentTab == tab,
                                        onClick = { currentTab = tab },
                                        icon = { Icon(tab.icon, contentDescription = Localization.t(profile.language, tab.labelKey)) },
                                        label = { Text(Localization.t(profile.language, tab.labelKey)) },
                                        modifier = Modifier.testTag("nav_${tab.name.lowercase()}"),
                                    )
                                }
                            }
                        }
                    },
                ) { padding ->
                    Row(
                        modifier = Modifier
                            .fillMaxSize()
                            .padding(padding),
                    ) {
                        if (useRail) {
                            NavigationRail {
                                AppTab.entries.forEach { tab ->
                                    NavigationRailItem(
                                        selected = currentTab == tab,
                                        onClick = { currentTab = tab },
                                        icon = { Icon(tab.icon, contentDescription = Localization.t(profile.language, tab.labelKey)) },
                                        label = { Text(Localization.t(profile.language, tab.labelKey)) },
                                    )
                                }
                            }
                        }

                        if (profileState is UiState.Loading) {
                            androidx.compose.foundation.layout.Box(
                                modifier = Modifier.fillMaxSize(),
                                contentAlignment = Alignment.Center,
                            ) {
                                CircularProgressIndicator(color = MaterialTheme.colorScheme.primary)
                            }
                        } else {
                            when (currentTab) {
                                AppTab.HOME -> HomeTab(
                                    profile = profile,
                                    selectedMapId = selectedMapId,
                                    selectedModeId = selectedModeId,
                                    onMapSelected = viewModel::setSelectedMap,
                                    onModeSelected = viewModel::setSelectedMode,
                                    onUpdateSettings = viewModel::updateSettings,
                                    onLaunchSolo = viewModel::launchSoloMatch,
                                    onGoOnline = { currentTab = AppTab.ONLINE },
                                    onGoCharacters = { currentTab = AppTab.CHARACTERS },
                                )

                                AppTab.CHARACTERS -> CharactersTab(
                                    profile = profile,
                                    savedSkins = savedSkins,
                                    activeSkinId = activeSkinId,
                                    onSelectCharacter = viewModel::selectCharacter,
                                    onUpdateSettings = viewModel::updateSettings,
                                    onImportSkin = viewModel::importSkinFromUri,
                                    onSelectSkin = viewModel::selectActiveSkin,
                                    onDeleteSkin = viewModel::deleteSkin,
                                )

                                AppTab.ONLINE -> OnlineTab(
                                    profile = profile,
                                    activeRoom = activeRoom,
                                    myRoomsState = myRoomsState,
                                    currentUserId = currentUserId,
                                    onCreateRoom = viewModel::createOnlineRoom,
                                    onJoinRoom = viewModel::joinOnlineRoom,
                                    onSelectRoom = viewModel::selectActiveRoom,
                                    onStartMatch = viewModel::startOnlineMatch,
                                    onEnterLiveMatch = viewModel::launchOnlineMatch,
                                    onLeaveRoom = viewModel::leaveOnlineRoom,
                                )

                                AppTab.SETTINGS -> SettingsTab(
                                    profile = profile,
                                    onUpdateSettings = viewModel::updateSettings,
                                    onUpdateDisplayName = { name -> viewModel.updateDisplayName(name) },
                                    onGoCharacters = { currentTab = AppTab.CHARACTERS },
                                    onSignOut = {
                                        signOutUser(credentialManager, scope)
                                    },
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}
