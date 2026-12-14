package com.localskincare.navigation

import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.navigation.NavDestination.Companion.hierarchy
import androidx.navigation.NavGraph.Companion.findStartDestination
import androidx.navigation.NavHostController
import androidx.navigation.NavType
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import androidx.navigation.navArgument
import com.localskincare.data.mock.findCategory
import com.localskincare.data.mock.findProduct
import com.localskincare.data.mock.productsForCategory
import com.localskincare.data.mock.skincareCategories
import com.localskincare.navigation.AppDestination.*
import com.localskincare.presentation.cart.CartScreen
import com.localskincare.presentation.cart.CartState
import com.localskincare.presentation.catalog.CatalogScreen
import com.localskincare.presentation.categories.CategoriesScreen
import com.localskincare.presentation.home.HomeScreen
import com.localskincare.presentation.orders.OrdersScreen
import com.localskincare.presentation.products.ProductDetailsScreen
import com.localskincare.presentation.profile.ProfileScreen
import com.localskincare.ui.components.LocalSkincareBottomBar

@Composable
fun LocalSkincareNavigation() {
    val navController = rememberNavController()
    val cartState = rememberSaveable(saver = CartState.Saver) { CartState() }
    val backStackEntry by navController.currentBackStackEntryAsState()
    val currentDestination = backStackEntry?.destination
    val selectedRoute = when (currentDestination?.route) {
        ProductRoutes.CatalogPattern -> Categories.route
        ProductRoutes.ProductDetailsPattern ->
            backStackEntry?.arguments?.getString("source") ?: Home.route
        else -> AppDestination.entries.firstOrNull { destination ->
            currentDestination?.hierarchy?.any { it.route == destination.route } == true
        }?.route
    }

    Scaffold(
        containerColor = MaterialTheme.colorScheme.background,
        bottomBar = {
            LocalSkincareBottomBar(
                destinations = AppDestination.entries.toList(),
                selectedRoute = selectedRoute,
                cartItemCount = cartState.itemCount,
                onDestinationSelected = { destination ->
                    navController.navigateTo(destination)
                },
            )
        },
    ) { contentPadding ->
        LocalSkincareNavHost(
            navController = navController,
            cartState = cartState,
            modifier = Modifier.padding(contentPadding),
        )
    }
}

@Composable
private fun LocalSkincareNavHost(
    navController: NavHostController,
    cartState: CartState,
    modifier: Modifier = Modifier,
) {
    NavHost(
        navController = navController,
        startDestination = Home.route,
        modifier = modifier,
    ) {
        composable(Home.route) {
            HomeScreen(
                cartState = cartState,
                onBrowseCategories = { navController.navigateTo(Categories) },
                onOpenCart = { navController.navigateTo(Cart) },
                onOpenProduct = { product ->
                    navController.navigate(ProductRoutes.productDetails(product.id, Home.route))
                },
                onOpenCategory = { category ->
                    navController.navigate(ProductRoutes.catalog(category.id))
                },
            )
        }
        composable(Categories.route) {
            CategoriesScreen(
                categories = skincareCategories,
                products = com.localskincare.data.mock.mockProductCatalog,
                onCategorySelected = { category ->
                    navController.navigate(ProductRoutes.catalog(category.id))
                },
            )
        }
        composable(ProductRoutes.CatalogPattern) { entry ->
            val category = findCategory(entry.arguments?.getString("categoryId").orEmpty())
            CatalogScreen(
                category = category,
                products = category?.let(::productsForCategory).orEmpty(),
                cartState = cartState,
                onBack = { navController.popBackStack() },
                onOpenProduct = { product ->
                    navController.navigate(ProductRoutes.productDetails(product.id, Categories.route))
                },
            )
        }
        composable(
            route = ProductRoutes.ProductDetailsPattern,
            arguments = listOf(
                navArgument("productId") { type = NavType.StringType },
                navArgument("source") {
                    type = NavType.StringType
                    defaultValue = Home.route
                },
            ),
        ) { entry ->
            ProductDetailsScreen(
                product = findProduct(entry.arguments?.getString("productId").orEmpty()),
                cartState = cartState,
                onBack = { navController.popBackStack() },
            )
        }
        composable(Cart.route) {
            CartScreen(
                cartState = cartState,
                onBrowseCategories = { navController.navigateTo(Categories) },
            )
        }
        composable(Orders.route) { OrdersScreen() }
        composable(Profile.route) {
            ProfileScreen(
                onOpenOrders = { navController.navigateTo(Orders) },
            )
        }
    }
}

private fun NavHostController.navigateTo(destination: AppDestination) {
    navigate(destination.route) {
        popUpTo(graph.findStartDestination().id) {
            saveState = true
        }
        launchSingleTop = true
        restoreState = true
    }
}
