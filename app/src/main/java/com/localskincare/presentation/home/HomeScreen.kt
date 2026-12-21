package com.localskincare.presentation.home

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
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
import com.localskincare.models.SkincareCategory
import com.localskincare.presentation.cart.CartViewModel
import com.localskincare.presentation.catalog.CatalogViewModel
import com.localskincare.presentation.home.components.HomeCategorySection
import com.localskincare.presentation.home.components.HomeGreeting
import com.localskincare.presentation.home.components.HomeHeader
import com.localskincare.presentation.home.components.HomeProductSection
import com.localskincare.presentation.home.components.HomePromoBanner
import com.localskincare.presentation.home.components.HomePromoImageUrl
import com.localskincare.presentation.home.components.HomeSearchField
import com.localskincare.ui.components.ErrorStateCard
import com.localskincare.ui.components.LoadingStateCard
import com.localskincare.ui.components.ScreenFrame
import com.localskincare.ui.components.SnackbarMessages

@Composable
fun HomeScreen(
    viewModel: CatalogViewModel,
    cartViewModel: CartViewModel,
    onBrowseCategories: () -> Unit,
    onOpenCart: () -> Unit,
    onOpenProduct: (Product) -> Unit,
    onOpenCategory: (SkincareCategory) -> Unit,
) {
    val homeState by viewModel.homeState.collectAsState()
    val searchState by viewModel.searchState.collectAsState()
    val cartState by cartViewModel.state.collectAsState()
    val pendingProductIds by cartViewModel.pendingProductIds.collectAsState()
    val snackbarHostState = remember { SnackbarHostState() }

    LaunchedEffect(Unit) { viewModel.loadHome() }
    SnackbarMessages(messages = cartViewModel.messages, snackbarHostState = snackbarHostState)

    val cartQuantities = remember(cartState.cart.items) {
        cartState.cart.items.associate { it.productId to it.quantity }
    }
    val addToCart: (Product) -> Unit = { product -> cartViewModel.addToCart(product) }

    Box(modifier = Modifier.fillMaxSize()) {
        ScreenFrame {
            HomeHeader(
                cartItemCount = cartState.itemCount,
                onOpenCart = onOpenCart,
            )
            HomeGreeting()
            HomeSearchField(
                query = searchState.query,
                onQueryChange = viewModel::onSearchQueryChange,
            )
            HomePromoBanner(
                imageUrl = HomePromoImageUrl,
                onShopNow = onBrowseCategories,
            )

            if (searchState.query.isNotBlank()) {
                when {
                    searchState.isSearching && searchState.results.isEmpty() -> {
                        HomeProductSection(
                            eyebrow = "MATCHING YOUR SEARCH",
                            title = "Search results",
                            products = emptyList(),
                            cartQuantities = cartQuantities,
                            pendingProductIds = pendingProductIds,
                            onProductClick = onOpenProduct,
                            onAddToCart = addToCart,
                            isSearching = true,
                        )
                        LoadingStateCard("Searching products...")
                    }
                    searchState.error != null -> {
                        HomeProductSection(
                            eyebrow = "MATCHING YOUR SEARCH",
                            title = "Search results",
                            products = emptyList(),
                            cartQuantities = cartQuantities,
                            pendingProductIds = pendingProductIds,
                            onProductClick = onOpenProduct,
                            onAddToCart = addToCart,
                            isSearching = false,
                        )
                        ErrorStateCard(
                            message = searchState.error.orEmpty(),
                            onRetry = viewModel::retrySearch,
                        )
                    }
                    else -> HomeProductSection(
                        eyebrow = "MATCHING YOUR SEARCH",
                        title = "Search results",
                        products = searchState.results,
                        cartQuantities = cartQuantities,
                        pendingProductIds = pendingProductIds,
                        onProductClick = onOpenProduct,
                        onAddToCart = addToCart,
                        emptyMessage = "No products match that search. Try another name.",
                        isSearching = searchState.isSearching,
                    )
                }
            } else if (homeState.isLoading && homeState.featured.isEmpty()) {
                LoadingStateCard("Loading products...")
            } else if (homeState.error != null && homeState.featured.isEmpty()) {
                ErrorStateCard(
                    message = homeState.error.orEmpty(),
                    onRetry = viewModel::loadHome,
                )
            } else {
                if (homeState.categories.isNotEmpty()) {
                    HomeCategorySection(
                        categories = homeState.categories,
                        onCategorySelected = onOpenCategory,
                    )
                }
                HomeProductSection(
                    eyebrow = "CURATED FOR YOUR RITUAL",
                    title = "Featured products",
                    products = homeState.featured,
                    cartQuantities = cartQuantities,
                    pendingProductIds = pendingProductIds,
                    onProductClick = onOpenProduct,
                    onAddToCart = addToCart,
                    emptyMessage = "Products are coming soon.",
                )
                if (homeState.bestSellers.isNotEmpty()) {
                    HomeProductSection(
                        eyebrow = "LOVED BY OUR COMMUNITY",
                        title = "Best sellers",
                        products = homeState.bestSellers,
                        cartQuantities = cartQuantities,
                        pendingProductIds = pendingProductIds,
                        onProductClick = onOpenProduct,
                        onAddToCart = addToCart,
                    )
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
