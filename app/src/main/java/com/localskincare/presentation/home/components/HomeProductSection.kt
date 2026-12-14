package com.localskincare.presentation.home.components

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.localskincare.core.LocalSkincareSpacing
import com.localskincare.models.Product
import com.localskincare.presentation.cart.CartState
import com.localskincare.presentation.products.components.ProductCard

@Composable
fun HomeProductSection(
    eyebrow: String,
    title: String,
    products: List<Product>,
    cartState: CartState,
    onProductClick: (Product) -> Unit,
    onAddToCart: (Product) -> Unit,
) {
    androidx.compose.foundation.layout.Column(
        verticalArrangement = Arrangement.spacedBy(LocalSkincareSpacing.medium),
    ) {
        HomeSectionHeading(eyebrow = eyebrow, title = title)
        if (products.isEmpty()) {
            Text(
                text = "No products match that search. Try another name.",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        } else {
            LazyRow(
                contentPadding = PaddingValues(end = LocalSkincareSpacing.small),
                horizontalArrangement = Arrangement.spacedBy(LocalSkincareSpacing.medium),
            ) {
                items(products, key = Product::id) { product ->
                    ProductCard(
                        product = product,
                        cartQuantity = cartState.quantityOf(product.id),
                        onClick = { onProductClick(product) },
                        onAddToCart = { onAddToCart(product) },
                        modifier = Modifier.width(208.dp),
                    )
                }
            }
        }
    }
}
