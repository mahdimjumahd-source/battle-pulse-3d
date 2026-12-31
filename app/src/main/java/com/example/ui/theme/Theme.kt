package com.example.ui.theme

import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.unit.dp

private val TacticalDarkColorScheme = darkColorScheme(
    primary = CyanPulse,
    onPrimary = ObsidianBg,
    primaryContainer = SlateElevated,
    onPrimaryContainer = CyanPulse,
    secondary = EmberCoral,
    onSecondary = TextPrimaryDark,
    secondaryContainer = EmberCoralDark,
    onSecondaryContainer = TextPrimaryDark,
    tertiary = TacticalEmerald,
    onTertiary = ObsidianBg,
    background = ObsidianBg,
    onBackground = TextPrimaryDark,
    surface = NavySurface,
    onSurface = TextPrimaryDark,
    surfaceVariant = SlateCard,
    onSurfaceVariant = TextSecondaryDark,
    outline = SlateBorder,
    error = TeamRed,
    onError = TextPrimaryDark,
)

private val TacticalLightColorScheme = lightColorScheme(
    primary = CyanPrimaryLight,
    onPrimary = LightSurface,
    primaryContainer = LightCard,
    onPrimaryContainer = CyanPrimaryLight,
    secondary = EmberCoralDark,
    onSecondary = LightSurface,
    secondaryContainer = LightCard,
    onSecondaryContainer = EmberCoralDark,
    tertiary = TacticalEmerald,
    onTertiary = TextPrimaryLight,
    background = LightBg,
    onBackground = TextPrimaryLight,
    surface = LightSurface,
    onSurface = TextPrimaryLight,
    surfaceVariant = LightCard,
    onSurfaceVariant = TextSecondaryLight,
    outline = LightBorder,
    error = TeamRed,
    onError = LightSurface,
)

private val TacticalShapes = Shapes(
    small = RoundedCornerShape(10.dp),
    medium = RoundedCornerShape(16.dp),
    large = RoundedCornerShape(22.dp),
    extraLarge = RoundedCornerShape(28.dp),
)

@Composable
fun BattlePulseTheme(
    darkTheme: Boolean = true,
    content: @Composable () -> Unit,
) {
    val colorScheme = if (darkTheme) TacticalDarkColorScheme else TacticalLightColorScheme
    MaterialTheme(
        colorScheme = colorScheme,
        typography = BattlePulseTypography,
        shapes = TacticalShapes,
        content = content,
    )
}
