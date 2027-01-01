package com.example.ui

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color as AndroidColor
import android.graphics.Paint
import android.graphics.Rect
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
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
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.UploadFile
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import coil.compose.AsyncImage
import com.example.data.GameCatalog
import com.example.data.Localization
import com.example.data.PlayerProfile
import com.example.ui.theme.CyanPulse
import com.example.ui.theme.ObsidianBg
import com.example.ui.theme.TacticalEmerald
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import android.util.Base64

@Composable
fun CharactersTab(
    profile: PlayerProfile,
    savedSkins: List<SavedSkinItem>,
    activeSkinId: String,
    onSelectCharacter: (String) -> Unit,
    onUpdateSettings: (Map<String, Any>) -> Unit,
    onImportSkin: (android.content.Context, Uri, String) -> Unit,
    onSelectSkin: (String) -> Unit,
    onDeleteSkin: (String) -> Unit,
    modifier: Modifier = Modifier,
) {
    val context = LocalContext.current
    val lang = profile.language

    var pendingUri by remember { mutableStateOf<Uri?>(null) }
    var pendingName by remember { mutableStateOf("") }
    var pendingPreviewBmp by remember { mutableStateOf<Bitmap?>(null) }
    var pendingMeta by remember { mutableStateOf("") }

    // Zero-permission Android Photo Picker (Google Play compliant)
    val skinPickerLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.PickVisualMedia()
    ) { uri ->
        if (uri != null) {
            pendingUri = uri
            pendingName = "Skin ${savedSkins.size + 1}"
        }
    }

    LaunchedEffect(pendingUri) {
        val uri = pendingUri
        if (uri == null) {
            pendingPreviewBmp = null
            pendingMeta = ""
            return@LaunchedEffect
        }
        withContext(Dispatchers.IO) {
            try {
                val bytes = context.contentResolver.openInputStream(uri)?.use { it.readBytes() }
                if (bytes != null && bytes.isNotEmpty()) {
                    val bmp = BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
                    if (bmp != null) {
                        val isLegacy = bmp.height <= bmp.width / 2 + 1
                        val out = Bitmap.createBitmap(128, 128, Bitmap.Config.ARGB_8888)
                        val c = Canvas(out)
                        c.drawColor(AndroidColor.parseColor("#0E1726"))
                        val sc = (bmp.width / 64f).coerceAtLeast(1f)
                        val p = Paint().apply { isFilterBitmap = false }
                        val headSrc = Rect(
                            (8 * sc).toInt(), (8 * sc).toInt(),
                            (16 * sc).toInt().coerceAtMost(bmp.width),
                            (16 * sc).toInt().coerceAtMost(bmp.height),
                        )
                        c.drawBitmap(bmp, headSrc, Rect(12, 12, 116, 116), p)
                        if ((48 * sc).toInt() <= bmp.width && (16 * sc).toInt() <= bmp.height) {
                            val hatSrc = Rect((40 * sc).toInt(), (8 * sc).toInt(), (48 * sc).toInt(), (16 * sc).toInt())
                            c.drawBitmap(bmp, hatSrc, Rect(4, 4, 124, 124), p)
                        }
                        val fmt = if (isLegacy) "${bmp.width}×${bmp.height} (Legacy)" else if (bmp.width > 64) "${bmp.width}×${bmp.height} (HD)" else "${bmp.width}×${bmp.height}"
                        bmp.recycle()
                        pendingPreviewBmp = out
                        pendingMeta = fmt
                    }
                }
            } catch (_: Exception) {
            }
        }
    }

    LazyColumn(
        modifier = modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(
                    text = Localization.t(lang, "switch_char"),
                    style = MaterialTheme.typography.headlineMedium,
                )
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    FilterChip(
                        selected = profile.renderStyle != "2d",
                        onClick = { onUpdateSettings(mapOf("renderStyle" to "3d")) },
                        label = { Text(Localization.t(lang, "render_3d")) },
                        modifier = Modifier.testTag("char_render_3d_chip"),
                    )
                    FilterChip(
                        selected = profile.renderStyle == "2d",
                        onClick = { onUpdateSettings(mapOf("renderStyle" to "2d")) },
                        label = { Text(Localization.t(lang, "render_2d")) },
                        modifier = Modifier.testTag("char_render_2d_chip"),
                    )
                }

                // Minecraft White Template + PNG Skin Uploader & Saved Skins (up to 5)
                Surface(
                    shape = RoundedCornerShape(16.dp),
                    color = CyanPulse.copy(alpha = 0.1f),
                    border = BorderStroke(1.dp, CyanPulse.copy(alpha = 0.5f)),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Column(
                        modifier = Modifier.padding(14.dp),
                        verticalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        Text(
                            text = if (savedSkins.isNotEmpty()) Localization.t(lang, "skin_loaded")
                            else Localization.t(lang, "skin_not_loaded"),
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurface,
                        )
                        Button(
                            onClick = {
                                skinPickerLauncher.launch(
                                    PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)
                                )
                            },
                            shape = RoundedCornerShape(12.dp),
                            colors = ButtonDefaults.buttonColors(
                                containerColor = CyanPulse,
                                contentColor = ObsidianBg,
                            ),
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(48.dp)
                                .testTag("import_skin_button"),
                        ) {
                            Icon(Icons.Rounded.UploadFile, null, modifier = Modifier.size(20.dp))
                            Spacer(Modifier.width(8.dp))
                            Text(Localization.t(lang, "import_skin"), fontWeight = FontWeight.Bold)
                        }

                        // Preview & Confirm Card
                        if (pendingUri != null && pendingPreviewBmp != null) {
                            Surface(
                                shape = RoundedCornerShape(14.dp),
                                color = MaterialTheme.colorScheme.surface,
                                border = BorderStroke(1.dp, CyanPulse),
                                modifier = Modifier.fillMaxWidth(),
                            ) {
                                Column(
                                    modifier = Modifier.padding(12.dp),
                                    verticalArrangement = Arrangement.spacedBy(8.dp),
                                    horizontalAlignment = Alignment.CenterHorizontally,
                                ) {
                                    Image(
                                        bitmap = pendingPreviewBmp!!.asImageBitmap(),
                                        contentDescription = "Skin preview",
                                        filterQuality = FilterQuality.None,
                                        modifier = Modifier
                                            .size(88.dp)
                                            .clip(RoundedCornerShape(12.dp)),
                                    )
                                    if (pendingMeta.isNotBlank()) {
                                        Text(
                                            pendingMeta,
                                            style = MaterialTheme.typography.labelMedium,
                                            color = CyanPulse,
                                        )
                                    }
                                    OutlinedTextField(
                                        value = pendingName,
                                        onValueChange = { if (it.length <= 20) pendingName = it },
                                        label = { Text(Localization.t(lang, "skin_name_label")) },
                                        singleLine = true,
                                        modifier = Modifier.fillMaxWidth(),
                                    )
                                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                        OutlinedButton(
                                            onClick = { pendingUri = null },
                                            modifier = Modifier.weight(1f).height(48.dp),
                                        ) {
                                            Text("✕")
                                        }
                                        Button(
                                            onClick = {
                                                val uriToSave = pendingUri ?: return@Button
                                                onImportSkin(context, uriToSave, pendingName)
                                                pendingUri = null
                                            },
                                            colors = ButtonDefaults.buttonColors(
                                                containerColor = TacticalEmerald,
                                                contentColor = ObsidianBg,
                                            ),
                                            modifier = Modifier.weight(2f).height(48.dp).testTag("confirm_skin_button"),
                                        ) {
                                            Text(Localization.t(lang, "save_skin_btn"), fontWeight = FontWeight.Bold)
                                        }
                                    }
                                }
                            }
                        }

                        // Saved Skins Carousel (up to 5)
                        if (savedSkins.isNotEmpty()) {
                            Text(
                                text = "${Localization.t(lang, "saved_skins_label")} (${savedSkins.size}/5)",
                                style = MaterialTheme.typography.labelLarge,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                            LazyRow(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                                items(savedSkins, key = { it.id }) { skin ->
                                    val isCurrent = skin.id == activeSkinId && profile.selectedCharacter == "custom_skin"
                                    val thumbBmp = remember(skin.thumbUrl) {
                                        try {
                                            val b64 = skin.thumbUrl.substringAfter("base64,", "")
                                            val bytes = Base64.decode(b64, Base64.DEFAULT)
                                            BitmapFactory.decodeByteArray(bytes, 0, bytes.size)?.asImageBitmap()
                                        } catch (_: Exception) {
                                            null
                                        }
                                    }
                                    Surface(
                                        shape = RoundedCornerShape(14.dp),
                                        color = if (isCurrent) CyanPulse.copy(alpha = 0.2f) else MaterialTheme.colorScheme.surface,
                                        border = BorderStroke(if (isCurrent) 2.dp else 1.dp, if (isCurrent) CyanPulse else MaterialTheme.colorScheme.outline),
                                        modifier = Modifier
                                            .width(96.dp)
                                            .clickable { onSelectSkin(skin.id) }
                                            .testTag("saved_skin_${skin.id}"),
                                    ) {
                                        Box {
                                            Column(
                                                modifier = Modifier
                                                    .fillMaxWidth()
                                                    .padding(8.dp),
                                                horizontalAlignment = Alignment.CenterHorizontally,
                                                verticalArrangement = Arrangement.spacedBy(4.dp),
                                            ) {
                                                if (thumbBmp != null) {
                                                    Image(
                                                        bitmap = thumbBmp,
                                                        contentDescription = skin.name,
                                                        filterQuality = FilterQuality.None,
                                                        modifier = Modifier
                                                            .size(52.dp)
                                                            .clip(RoundedCornerShape(8.dp)),
                                                    )
                                                }
                                                Text(
                                                    text = skin.name,
                                                    style = MaterialTheme.typography.labelSmall,
                                                    maxLines = 1,
                                                    overflow = TextOverflow.Ellipsis,
                                                )
                                            }
                                            IconButton(
                                                onClick = { onDeleteSkin(skin.id) },
                                                modifier = Modifier.align(Alignment.TopEnd),
                                            ) {
                                                Icon(
                                                    imageVector = Icons.Rounded.Close,
                                                    contentDescription = "Delete skin",
                                                    tint = MaterialTheme.colorScheme.error,
                                                    modifier = Modifier.size(16.dp),
                                                )
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        items(GameCatalog.characters, key = { it.id }) { char ->
            val selected = profile.selectedCharacter == char.id
            val accent = Color(char.accentHex)
            val preview = if (LocalInspectionMode.current) painterResource(char.thumbnailRes) else null

            Card(
                shape = RoundedCornerShape(20.dp),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant),
                border = BorderStroke(
                    width = if (selected) 2.dp else 1.dp,
                    color = if (selected) CyanPulse else MaterialTheme.colorScheme.outline,
                ),
                modifier = Modifier
                    .fillMaxWidth()
                    .testTag("character_card_${char.id}"),
            ) {
                Row(
                    modifier = Modifier.padding(12.dp),
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    AsyncImage(
                        model = char.thumbnailRes,
                        contentDescription = Localization.t(lang, char.nameKey),
                        placeholder = preview,
                        error = preview,
                        modifier = Modifier
                            .size(92.dp)
                            .clip(RoundedCornerShape(16.dp)),
                        contentScale = ContentScale.Crop,
                    )

                    Column(
                        modifier = Modifier.weight(1f),
                        verticalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                        ) {
                            Surface(
                                shape = RoundedCornerShape(8.dp),
                                color = accent.copy(alpha = 0.2f),
                            ) {
                                Text(
                                    text = Localization.t(lang, char.tagKey),
                                    style = MaterialTheme.typography.labelSmall,
                                    color = accent,
                                    modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp),
                                )
                            }
                            if (selected) {
                                Icon(
                                    imageVector = Icons.Rounded.CheckCircle,
                                    contentDescription = Localization.t(lang, "equipped"),
                                    tint = TacticalEmerald,
                                    modifier = Modifier.size(18.dp),
                                )
                            }
                        }

                        Text(
                            text = Localization.t(lang, char.nameKey),
                            style = MaterialTheme.typography.titleMedium,
                            color = MaterialTheme.colorScheme.onSurface,
                        )
                        Text(
                            text = Localization.t(lang, char.descKey),
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            maxLines = 2,
                        )

                        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            RatingMini(Localization.t(lang, "speed"), char.speedRating, CyanPulse, Modifier.weight(1f))
                            RatingMini(Localization.t(lang, "armor"), char.armorRating, accent, Modifier.weight(1f))
                        }

                        if (selected) {
                            OutlinedButton(
                                onClick = {},
                                enabled = false,
                                shape = RoundedCornerShape(12.dp),
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .height(48.dp),
                            ) {
                                Text(Localization.t(lang, "equipped"), color = TacticalEmerald)
                            }
                        } else {
                            Button(
                                onClick = { onSelectCharacter(char.id) },
                                shape = RoundedCornerShape(12.dp),
                                colors = ButtonDefaults.buttonColors(
                                    containerColor = MaterialTheme.colorScheme.primary,
                                    contentColor = MaterialTheme.colorScheme.onPrimary,
                                ),
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .height(48.dp)
                                    .testTag("select_char_${char.id}"),
                            ) {
                                Text(Localization.t(lang, "select"), fontWeight = FontWeight.Bold)
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun RatingMini(label: String, value: Int, color: Color, modifier: Modifier = Modifier) {
    Column(modifier = modifier, verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Text(
            text = "$label $value",
            style = MaterialTheme.typography.labelMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        LinearProgressIndicator(
            progress = { value / 100f },
            modifier = Modifier
                .fillMaxWidth()
                .height(5.dp)
                .clip(RoundedCornerShape(99.dp)),
            color = color,
            trackColor = MaterialTheme.colorScheme.outline.copy(alpha = 0.35f),
        )
    }
}
