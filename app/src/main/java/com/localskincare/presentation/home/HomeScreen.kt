package com.localskincare.presentation.home

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.localskincare.core.LocalSkincareSpacing
import com.localskincare.data.mock.bestSellingProducts
import com.localskincare.data.mock.featuredProducts
import com.localskincare.data.mock.mockProductCatalog
import com.localskincare.data.mock.skincareCategories
import com.localskincare.data.mock.homePromoImageUrl
import com.localskincare.models.Product
import com.localskincare.models.SkincareCategory
import com.localskincare.presentation.cart.CartState
import com.localskincare.presentation.home.components.HomeCategorySection
import com.localskincare.presentation.home.components.HomeGreeting
import com.localskincare.presentation.home.components.HomeHeader
import com.localskincare.presentation.home.components.HomeProductSection
import com.localskincare.presentation.home.components.HomePromoBanner
import com.localskincare.presentation.home.components.HomeSearchField
import com.localskincare.ui.components.ScreenFrame
import kotlinx.coroutines.launch

@Composable
fun HomeScreen(
    cartState: CartState,
    onBrowseCategories: () -> Unit,
    onOpenCart: () -> Unit,
    onOpenProduct: (Product) -> Unit,
    onOpenCategory: (SkincareCategory) -> Unit,
) {
    var searchQuery by rememberSaveable { mutableStateOf("") }
    val snackbarHostState = remember { SnackbarHostState() }
    val coroutineScope = rememberCoroutineScope()
    val matchingProducts = remember(searchQuery) {
        if (searchQuery.isBlank()) {
            featuredProducts
        } else {
            mockProductCatalog.filter { it.name.contains(searchQuery.trim(), ignoreCase = true) }
        }
    }
    val matchingBestSellers = remember(searchQuery) {
        bestSellingProducts.filter { it.name.contains(searchQuery.trim(), ignoreCase = true) }
    }
    val addToCart: (Product) -> Unit = { product ->
        val currentQuantity = cartState.quantityOf(product.id)
        cartState.add(product)
        coroutineScope.launch {
            val message = if (cartState.quantityOf(product.id) > currentQuantity) {
                "${product.name} added to your bag"
            } else {
                "All available ${product.name.lowercase()} are already in your bag"
            }
            snackbarHostState.showSnackbar(message)
        }
    }

    Box(modifier = Modifier.fillMaxSize()) {
        ScreenFrame {
            HomeHeader(
                cartItemCount = cartState.itemCount,
                onOpenCart = onOpenCart,
            )
            HomeGreeting()
            HomeSearchField(
                query = searchQuery,
                onQueryChange = { searchQuery = it },
            )
            HomePromoBanner(
                imageUrl = homePromoImageUrl,
                onShopNow = onBrowseCategories,
            )
            HomeCategorySection(
                categories = skincareCategories,
                onCategorySelected = onOpenCategory,
            )
            HomeProductSection(
                eyebrow = if (searchQuery.isBlank()) "CURATED FOR YOUR RITUAL" else "MATCHING YOUR SEARCH",
                title = if (searchQuery.isBlank()) "Featured products" else "Search results",
                products = matchingProducts,
                cartState = cartState,
                onProductClick = onOpenProduct,
                onAddToCart = addToCart,
            )
            if (searchQuery.isBlank()) {
                HomeProductSection(
                    eyebrow = "LOVED BY OUR COMMUNITY",
                    title = "Best sellers",
                    products = bestSellingProducts,
                    cartState = cartState,
                    onProductClick = onOpenProduct,
                    onAddToCart = addToCart,
                )
            } else if (matchingBestSellers.isNotEmpty()) {
                HomeProductSection(
                    eyebrow = "LOVED BY OUR COMMUNITY",
                    title = "Best sellers",
                    products = matchingBestSellers,
                    cartState = cartState,
                    onProductClick = onOpenProduct,
                    onAddToCart = addToCart,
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
