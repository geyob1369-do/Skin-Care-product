package com.localskincare.presentation.cart

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.ShoppingCart
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.localskincare.core.LocalSkincareSpacing
import com.localskincare.data.mock.findProduct
import com.localskincare.models.Product
import com.localskincare.ui.components.EmptyStateCard
import com.localskincare.ui.components.ScreenFrame
import com.localskincare.ui.components.ScreenHeader
import com.localskincare.ui.components.SkincareRemoteImage
import com.localskincare.ui.formatting.formatEtb

@Composable
fun CartScreen(
    cartState: CartState,
    onBrowseCategories: () -> Unit,
) {
    val lineItems = cartState.lineQuantities.mapNotNull { (productId, quantity) ->
        findProduct(productId)?.let { it to quantity }
    }

    ScreenFrame {
        ScreenHeader(
            eyebrow = "YOUR SELECTION",
            title = "Shopping bag",
            description = "The good things you choose, all in one place.",
        )
        if (lineItems.isEmpty()) {
            EmptyStateCard(
                icon = Icons.Filled.ShoppingCart,
                title = "Your bag is taking a quiet moment",
                message = "When you find something you love, it will be waiting here.",
                actionLabel = "Explore categories",
                onAction = onBrowseCategories,
            )
        } else {
            Column(verticalArrangement = Arrangement.spacedBy(LocalSkincareSpacing.medium)) {
                lineItems.forEach { (product, quantity) ->
                    CartLineItem(
                        product = product,
                        quantity = quantity,
                        onQuantityChange = { cartState.setQuantity(product, it) },
                    )
                }
                Surface(
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(20.dp),
                    color = MaterialTheme.colorScheme.surface,
                ) {
                    Row(
                        modifier = Modifier.padding(LocalSkincareSpacing.medium),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween,
                    ) {
                        Text("Subtotal", style = MaterialTheme.typography.titleMedium)
                        Text(
                            text = formatEtb(lineItems.sumOf { (product, quantity) -> product.priceEtb * quantity }),
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.Bold,
                            color = MaterialTheme.colorScheme.primary,
                        )
                    }
                }
                Text(
                    text = "Delivery and payment are arranged during a later checkout step.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
    }
}

@Composable
private fun CartLineItem(
    product: Product,
    quantity: Int,
    onQuantityChange: (Int) -> Unit,
) {
    Surface(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(22.dp),
        color = MaterialTheme.colorScheme.surface,
        border = androidx.compose.foundation.BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
    ) {
        Row(
            modifier = Modifier.padding(10.dp),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            SkincareRemoteImage(
                imageUrl = product.imageUrl,
                contentDescription = product.name,
                modifier = Modifier
                    .height(104.dp)
                    .aspectRatio(0.82f),
                placeholderColor = MaterialTheme.colorScheme.primaryContainer,
                shape = RoundedCornerShape(16.dp),
                showLoadingIndicator = false,
            )
            Column(
                modifier = Modifier.weight(1f),
                verticalArrangement = Arrangement.spacedBy(5.dp),
            ) {
                Text(
                    text = product.category.uppercase(),
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.tertiary,
                )
                Text(
                    text = product.name,
                    style = MaterialTheme.typography.titleSmall,
                    color = MaterialTheme.colorScheme.onSurface,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
                Text(
                    text = formatEtb(product.priceEtb),
                    style = MaterialTheme.typography.bodyMedium,
                    fontWeight = FontWeight.SemiBold,
                    color = MaterialTheme.colorScheme.primary,
                )
                Row(verticalAlignment = Alignment.CenterVertically) {
                    QuantityButton(
                        imageVector = null,
                        text = "−",
                        description = "Remove one ${product.name}",
                        enabled = true,
                        onClick = { onQuantityChange(quantity - 1) },
                    )
                    Text(
                        text = quantity.toString(),
                        modifier = Modifier.padding(horizontal = 11.dp),
                        style = MaterialTheme.typography.titleSmall,
                    )
                    QuantityButton(
                        imageVector = Icons.Filled.Add,
                        text = "+",
                        description = "Add one ${product.name}",
                        enabled = quantity < product.availableQuantity,
                        onClick = { onQuantityChange(quantity + 1) },
                    )
                }
            }
        }
    }
}

@Composable
private fun QuantityButton(
    imageVector: androidx.compose.ui.graphics.vector.ImageVector?,
    text: String,
    description: String,
    enabled: Boolean,
    onClick: () -> Unit,
) {
    Surface(shape = CircleShape, color = MaterialTheme.colorScheme.primaryContainer) {
        IconButton(onClick = onClick, enabled = enabled, modifier = Modifier.size(32.dp)) {
            if (imageVector != null) {
                Icon(
                    imageVector = imageVector,
                    contentDescription = description,
                    tint = MaterialTheme.colorScheme.primary,
                    modifier = Modifier.size(16.dp),
                )
            } else {
                Text(text = text, color = MaterialTheme.colorScheme.primary)
            }
        }
    }
}
