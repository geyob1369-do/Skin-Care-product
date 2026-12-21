package com.localskincare.presentation.products

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Star
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.localskincare.core.LocalSkincareSpacing
import com.localskincare.models.Product
import com.localskincare.models.ProductImageTone
import com.localskincare.presentation.cart.CartViewModel
import com.localskincare.presentation.catalog.CatalogViewModel
import com.localskincare.ui.components.ErrorStateCard
import com.localskincare.ui.components.LoadingStateCard
import com.localskincare.ui.components.ScreenFrame
import com.localskincare.ui.components.SkincareRemoteImage
import com.localskincare.ui.components.SnackbarMessages
import com.localskincare.ui.formatting.formatEtb
import java.util.Locale

@Composable
fun ProductDetailsScreen(
    productId: Int,
    viewModel: CatalogViewModel,
    cartViewModel: CartViewModel,
    onBack: () -> Unit,
) {
    val state by viewModel.productState.collectAsState()
    val pendingProductIds by cartViewModel.pendingProductIds.collectAsState()
    val snackbarHostState = remember { SnackbarHostState() }

    LaunchedEffect(productId) { viewModel.loadProduct(productId) }
    SnackbarMessages(messages = cartViewModel.messages, snackbarHostState = snackbarHostState)

    Box(modifier = Modifier.fillMaxSize()) {
        when {
            state.isLoading -> {
                ScreenFrame {
                    BackButton(onBack)
                    LoadingStateCard("Loading product...")
                }
            }
            state.error != null -> {
                ScreenFrame {
                    BackButton(onBack)
                    ErrorStateCard(
                        message = state.error.orEmpty(),
                        onRetry = { viewModel.loadProduct(productId) },
                    )
                }
            }
            state.notFound || state.product == null -> {
                ScreenFrame {
                    BackButton(onBack)
                    Text(
                        text = "This product is no longer available.",
                        style = MaterialTheme.typography.titleLarge,
                        color = MaterialTheme.colorScheme.onBackground,
                    )
                }
            }
            else -> {
                val product = state.product ?: return@Box
                ProductDetailsContent(
                    product = product,
                    isAdding = product.id in pendingProductIds,
                    onBack = onBack,
                    onAddToCart = { quantity -> cartViewModel.addToCart(product, quantity) },
                )
            }
        }
        SnackbarHost(
            hostState = snackbarHostState,
            modifier = Modifier
                .align(Alignment.BottomCenter)
                .padding(horizontal = LocalSkincareSpacing.medium, vertical = 8.dp),
        )
    }
}

@Composable
private fun ProductDetailsContent(
    product: Product,
    isAdding: Boolean,
    onBack: () -> Unit,
    onAddToCart: (Int) -> Unit,
) {
    var quantity by rememberSaveable(product.id) {
        mutableIntStateOf(if (product.isPurchasable) 1 else 0)
    }

    ScreenFrame {
        BackButton(onBack)
        SkincareRemoteImage(
            imageUrl = product.imageUrl,
            contentDescription = product.name,
            modifier = Modifier
                .fillMaxWidth()
                .aspectRatio(0.96f),
            placeholderColor = product.imageTone.placeholderColor(),
            shape = RoundedCornerShape(28.dp),
            showLoadingIndicator = true,
        )
        Column(verticalArrangement = Arrangement.spacedBy(LocalSkincareSpacing.small)) {
            Text(
                text = product.category.uppercase(Locale.getDefault()),
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.tertiary,
            )
            Text(
                text = product.name,
                style = MaterialTheme.typography.headlineSmall,
                color = MaterialTheme.colorScheme.onBackground,
            )
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(5.dp),
            ) {
                Icon(
                    imageVector = Icons.Filled.Star,
                    contentDescription = null,
                    tint = Color(0xFFC49A58),
                    modifier = Modifier.size(17.dp),
                )
                Text(
                    text = "${String.format(Locale.US, "%.1f", product.rating)} rating",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            Text(
                text = formatEtb(product.priceEtb),
                style = MaterialTheme.typography.titleLarge,
                fontWeight = FontWeight.Bold,
                color = MaterialTheme.colorScheme.primary,
            )
        }
        Text(
            text = product.description,
            style = MaterialTheme.typography.bodyLarge,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Surface(
            shape = RoundedCornerShape(18.dp),
            color = MaterialTheme.colorScheme.surface,
            border = androidx.compose.foundation.BorderStroke(
                1.dp,
                MaterialTheme.colorScheme.outline,
            ),
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(LocalSkincareSpacing.medium),
                verticalArrangement = Arrangement.spacedBy(LocalSkincareSpacing.medium),
            ) {
                Text(
                    text = if (product.isPurchasable) {
                        "Available quantity · ${product.availableQuantity} in stock"
                    } else {
                        "Currently unavailable"
                    },
                    style = MaterialTheme.typography.titleSmall,
                    color = MaterialTheme.colorScheme.onSurface,
                )
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween,
                ) {
                    Text(
                        text = "Quantity",
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    QuantitySelector(
                        quantity = quantity,
                        canDecrease = quantity > 1,
                        canIncrease = product.isPurchasable && quantity < product.availableQuantity,
                        onDecrease = { quantity = (quantity - 1).coerceAtLeast(1) },
                        onIncrease = {
                            quantity = (quantity + 1).coerceAtMost(product.availableQuantity)
                        },
                    )
                }
            }
        }
        Button(
            onClick = { onAddToCart(quantity) },
            enabled = product.isPurchasable && quantity > 0 && !isAdding,
            modifier = Modifier.fillMaxWidth(),
            shape = RoundedCornerShape(16.dp),
            colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.primary),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                if (isAdding) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        CircularProgressIndicator(
                            modifier = Modifier.size(16.dp),
                            color = MaterialTheme.colorScheme.onPrimary,
                            strokeWidth = 2.dp,
                        )
                        Text("Adding...")
                    }
                } else {
                    Text("Add to bag")
                }
                Text(formatEtb(product.priceEtb * quantity))
            }
        }
    }
}

@Composable
private fun BackButton(onBack: () -> Unit) {
    IconButton(onClick = onBack) {
        Icon(
            imageVector = Icons.AutoMirrored.Filled.ArrowBack,
            contentDescription = "Back to products",
            tint = MaterialTheme.colorScheme.primary,
        )
    }
}

@Composable
private fun QuantitySelector(
    quantity: Int,
    canDecrease: Boolean,
    canIncrease: Boolean,
    onDecrease: () -> Unit,
    onIncrease: () -> Unit,
) {
    Surface(
        shape = CircleShape,
        color = MaterialTheme.colorScheme.background,
        border = androidx.compose.foundation.BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = onDecrease, enabled = canDecrease, modifier = Modifier.size(40.dp)) {
                Text(
                    text = "−",
                    style = MaterialTheme.typography.titleMedium,
                    color = if (canDecrease) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            Text(
                text = quantity.toString(),
                style = MaterialTheme.typography.titleMedium,
                color = MaterialTheme.colorScheme.onBackground,
            )
            IconButton(onClick = onIncrease, enabled = canIncrease, modifier = Modifier.size(40.dp)) {
                Icon(Icons.Filled.Add, contentDescription = "Increase quantity")
            }
        }
    }
}

private fun ProductImageTone.placeholderColor(): Color = when (this) {
    ProductImageTone.Sage -> Color(0xFFE3E9DF)
    ProductImageTone.Sand -> Color(0xFFF0E7D9)
    ProductImageTone.Clay -> Color(0xFFEADDD4)
    ProductImageTone.Cream -> Color(0xFFF0EDE3)
}
