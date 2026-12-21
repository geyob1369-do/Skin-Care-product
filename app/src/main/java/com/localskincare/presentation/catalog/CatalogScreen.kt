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
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.localskincare.core.LocalSkincareSpacing
import com.localskincare.models.Product
import com.localskincare.presentation.cart.CartViewModel
import com.localskincare.presentation.products.components.ProductCard
import com.localskincare.ui.components.ErrorStateCard
import com.localskincare.ui.components.LoadingStateCard
import com.localskincare.ui.components.SnackbarMessages

@Composable
fun CatalogScreen(
    categoryId: Int,
    viewModel: CatalogViewModel,
    cartViewModel: CartViewModel,
    onBack: () -> Unit,
    onOpenProduct: (Product) -> Unit,
) {
    val state by viewModel.categoryState.collectAsState()
    val cartState by cartViewModel.state.collectAsState()
    val pendingProductIds by cartViewModel.pendingProductIds.collectAsState()
    val snackbarHostState = remember { SnackbarHostState() }

    LaunchedEffect(categoryId) { viewModel.loadCategory(categoryId) }
    SnackbarMessages(messages = cartViewModel.messages, snackbarHostState = snackbarHostState)

    val cartQuantities = remember(cartState.cart.items) {
        cartState.cart.items.associate { it.productId to it.quantity }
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
                        text = state.categoryName ?: if (state.isLoading) "Loading..." else "Category unavailable",
                        style = MaterialTheme.typography.titleLarge,
                        color = MaterialTheme.colorScheme.onBackground,
                    )
                    Text(
                        text = if (!state.categoryFound && !state.isLoading) {
                            "Return to categories to continue."
                        } else {
                            "Thoughtful essentials, selected for you."
                        },
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }

            when {
                state.isLoading -> {
                    LoadingStateCard(
                        message = "Loading products...",
                        modifier = Modifier.padding(top = LocalSkincareSpacing.medium),
                    )
                }
                state.error != null -> {
                    ErrorStateCard(
                        message = state.error.orEmpty(),
                        onRetry = { viewModel.loadCategory(categoryId) },
                    )
                }
                !state.categoryFound -> {
                    Text(
                        text = "This category is not available.",
                        modifier = Modifier.padding(top = LocalSkincareSpacing.large),
                        style = MaterialTheme.typography.bodyLarge,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                state.products.isEmpty() -> {
                    Text(
                        text = "More products are coming soon.",
                        modifier = Modifier.padding(top = LocalSkincareSpacing.large),
                        style = MaterialTheme.typography.bodyLarge,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                else -> {
                    Text(
                        text = "${state.total} products",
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
                        items(state.products, key = Product::id) { product ->
                            ProductCard(
                                product = product,
                                cartQuantity = cartQuantities[product.id] ?: 0,
                                isAdding = product.id in pendingProductIds,
                                onClick = { onOpenProduct(product) },
                                onAddToCart = { cartViewModel.addToCart(product) },
                                modifier = Modifier.fillMaxWidth(),
                            )
                        }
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
