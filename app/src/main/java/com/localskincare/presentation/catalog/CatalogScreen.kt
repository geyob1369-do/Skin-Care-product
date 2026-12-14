package com.localskincare.presentation.catalog

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.localskincare.core.LocalSkincareSpacing
import com.localskincare.models.Product
import com.localskincare.models.SkincareCategory
import com.localskincare.presentation.cart.CartState
import com.localskincare.presentation.products.components.ProductCard
import kotlinx.coroutines.launch

@Composable
fun CatalogScreen(
    category: SkincareCategory?,
    products: List<Product>,
    cartState: CartState,
    onBack: () -> Unit,
    onOpenProduct: (Product) -> Unit,
) {
    val snackbarHostState = remember { SnackbarHostState() }
    val coroutineScope = rememberCoroutineScope()
    val addToCart: (Product) -> Unit = { product ->
        val before = cartState.quantityOf(product.id)
        cartState.add(product)
        coroutineScope.launch {
            snackbarHostState.showSnackbar(
                if (cartState.quantityOf(product.id) > before) {
                    "${product.name} added to your bag"
                } else {
                    "All available ${product.name.lowercase()} are already in your bag"
                },
            )
        }
    }

    Box(modifier = Modifier.fillMaxSize()) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(horizontal = LocalSkincareSpacing.screenHorizontal)
                .padding(top = LocalSkincareSpacing.small),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                IconButton(onClick = onBack) {
                    Icon(
                        imageVector = Icons.AutoMirrored.Filled.ArrowBack,
                        contentDescription = "Back to categories",
                        tint = MaterialTheme.colorScheme.primary,
                    )
                }
                Column {
                    Text(
                        text = category?.name ?: "Category unavailable",
                        style = MaterialTheme.typography.titleLarge,
                        color = MaterialTheme.colorScheme.onBackground,
                    )
                    Text(
                        text = if (category == null) "Return to categories to continue." else "Thoughtful essentials, selected for you.",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
            if (products.isEmpty()) {
                Text(
                    text = if (category == null) "This category is not available." else "More products are coming soon.",
                    modifier = Modifier.padding(top = LocalSkincareSpacing.large),
                    style = MaterialTheme.typography.bodyLarge,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            } else {
                Text(
                    text = "${products.size} products",
                    modifier = Modifier.padding(
                        start = 4.dp,
                        top = LocalSkincareSpacing.small,
                        bottom = LocalSkincareSpacing.medium,
                    ),
                    style = MaterialTheme.typography.labelLarge,
                    color = MaterialTheme.colorScheme.tertiary,
                )
                LazyVerticalGrid(
                    columns = GridCells.Fixed(2),
                    modifier = Modifier.weight(1f),
                    contentPadding = PaddingValues(bottom = 28.dp),
                    horizontalArrangement = Arrangement.spacedBy(LocalSkincareSpacing.medium),
                    verticalArrangement = Arrangement.spacedBy(LocalSkincareSpacing.medium),
                ) {
                    items(products, key = Product::id) { product ->
                        ProductCard(
                            product = product,
                            cartQuantity = cartState.quantityOf(product.id),
                            onClick = { onOpenProduct(product) },
                            onAddToCart = { addToCart(product) },
                            modifier = Modifier.fillMaxWidth(),
                        )
                    }
                }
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
