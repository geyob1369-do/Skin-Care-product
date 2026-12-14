package com.localskincare.core.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

private val LightColors = lightColorScheme(
    primary = Olive900,
    onPrimary = PureWhite,
    primaryContainer = Sage100,
    onPrimaryContainer = Olive900,
    secondary = Olive800,
    onSecondary = PureWhite,
    secondaryContainer = Olive200,
    onSecondaryContainer = Olive900,
    tertiary = Terracotta,
    onTertiary = PureWhite,
    background = WarmIvory,
    onBackground = Ink,
    surface = PureWhite,
    onSurface = Ink,
    surfaceVariant = Sage100,
    onSurfaceVariant = MutedInk,
    outline = SoftOutline,
)

private val DarkColors = darkColorScheme(
    primary = Olive200,
    onPrimary = DarkBackground,
    primaryContainer = Olive800,
    onPrimaryContainer = PureWhite,
    secondary = Olive200,
    onSecondary = DarkBackground,
    secondaryContainer = Olive800,
    onSecondaryContainer = PureWhite,
    tertiary = Color(0xFFD9A58D),
    onTertiary = DarkBackground,
    background = DarkBackground,
    onBackground = Color(0xFFE5E8E2),
    surface = DarkSurface,
    onSurface = Color(0xFFE5E8E2),
    surfaceVariant = Color(0xFF303931),
    onSurfaceVariant = Color(0xFFC2C9C0),
    outline = Color(0xFF59635A),
)

@Composable
fun LocalSkincareTheme(
    darkTheme: Boolean = isSystemInDarkTheme(),
    content: @Composable () -> Unit,
) {
    MaterialTheme(
        colorScheme = if (darkTheme) DarkColors else LightColors,
        typography = LocalSkincareTypography,
        content = content,
    )
}
