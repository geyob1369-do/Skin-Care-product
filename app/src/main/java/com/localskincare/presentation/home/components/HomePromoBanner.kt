package com.localskincare.presentation.home.components

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import com.localskincare.core.LocalSkincareSpacing
import com.localskincare.ui.components.SkincareRemoteImage

/** Static campaign artwork for the home banner (not product data). */
const val HomePromoImageUrl =
    "https://images.pexels.com/photos/7817511/pexels-photo-7817511.png?cs=srgb&dl=pexels-elena-druzhinina-54874780-7817511.jpg&fm=jpg"

@Composable
fun HomePromoBanner(
    imageUrl: String?,
    onShopNow: () -> Unit,
) {
    Box(
        modifier = Modifier
            .fillMaxWidth()
            .height(260.dp)
            .clip(RoundedCornerShape(28.dp)),
    ) {
        SkincareRemoteImage(
            imageUrl = imageUrl,
            contentDescription = null,
            modifier = Modifier.fillMaxSize(),
            contentScale = androidx.compose.ui.layout.ContentScale.Crop,
            placeholderColor = MaterialTheme.colorScheme.primary,
            shape = RoundedCornerShape(28.dp),
            showLoadingIndicator = false,
        )
        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(
                    Brush.horizontalGradient(
                        colorStops = arrayOf(
                            0f to Color(0xF52E4737),
                            0.56f to Color(0xD92E4737),
                            1f to Color(0x282E4737),
                        ),
                    ),
                ),
        )
        Column(
            modifier = Modifier
                .align(Alignment.CenterStart)
                .padding(horizontal = 24.dp, vertical = 28.dp)
                .widthIn(max = 264.dp),
            verticalArrangement = Arrangement.spacedBy(LocalSkincareSpacing.small),
        ) {
            Text(
                text = "A LITTLE CARE, EVERY DAY",
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.primaryContainer,
            )
            Text(
                text = "Feel good in\nyour own skin.",
                style = MaterialTheme.typography.headlineMedium,
                color = Color.White,
            )
            Text(
                text = "Thoughtful essentials for your everyday ritual.",
                style = MaterialTheme.typography.bodyMedium,
                color = Color.White.copy(alpha = 0.86f),
            )
            Button(
                onClick = onShopNow,
                modifier = Modifier.padding(top = LocalSkincareSpacing.extraSmall),
                shape = RoundedCornerShape(14.dp),
                colors = ButtonDefaults.buttonColors(
                    containerColor = MaterialTheme.colorScheme.surface,
                    contentColor = MaterialTheme.colorScheme.primary,
                ),
            ) {
                Text("Shop now")
            }
        }
    }
}
