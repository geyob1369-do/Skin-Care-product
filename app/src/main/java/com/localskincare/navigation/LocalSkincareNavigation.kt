package com.localskincare.navigation

import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavDestination.Companion.hierarchy
import androidx.navigation.NavGraph.Companion.findStartDestination
import androidx.navigation.NavHostController
import androidx.navigation.NavType
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import androidx.navigation.navArgument
import com.localskincare.LumaApplication
import com.localskincare.navigation.AppDestination.Cart
import com.localskincare.navigation.AppDestination.Categories
import com.localskincare.navigation.AppDestination.Home
import com.localskincare.navigation.AppDestination.Orders
import com.localskincare.navigation.AppDestination.Profile
import com.localskincare.presentation.addresses.AddressesScreen
import com.localskincare.presentation.addresses.AddressesViewModel
import com.localskincare.presentation.cart.CartScreen
import com.localskincare.presentation.cart.CartViewModel
import com.localskincare.presentation.catalog.CatalogScreen
import com.localskincare.presentation.catalog.CatalogViewModel
import com.localskincare.presentation.categories.CategoriesScreen
import com.localskincare.presentation.checkout.CheckoutScreen
import com.localskincare.presentation.checkout.CheckoutViewModel
import com.localskincare.presentation.home.HomeScreen
import com.localskincare.presentation.orders.OrderDetailsScreen
import com.localskincare.presentation.orders.OrderDetailsViewModel
import com.localskincare.presentation.orders.OrdersScreen
import com.localskincare.presentation.orders.OrdersViewModel
import com.localskincare.presentation.payment.PaymentScreen
import com.localskincare.presentation.payment.PaymentViewModel
import com.localskincare.presentation.products.ProductDetailsScreen
import com.localskincare.presentation.profile.ProfileScreen
import com.localskincare.presentation.profile.SessionViewModel
import com.localskincare.ui.components.LocalSkincareBottomBar

@Composable
fun LocalSkincareNavigation() {
    val context = LocalContext.current
    val container = remember(context) {
        (context.applicationContext as LumaApplication).container
    }
    val navController = rememberNavController()
    val cartState by container.cartRepository.state.collectAsState()
    val backStackEntry by navController.currentBackStackEntryAsState()
    val currentDestination = backStackEntry?.destination

    val selectedRoute = when (currentDestination?.route) {
        ProductRoutes.CatalogPattern -> Categories.route
        ProductRoutes.ProductDetailsPattern ->
            backStackEntry?.arguments?.getString("source") ?: Home.route
        ProductRoutes.Checkout -> Cart.route
        ProductRoutes.OrderDetailsPattern,
        ProductRoutes.PaymentPattern,
        -> Orders.route
        ProductRoutes.Addresses -> Profile.route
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
        NavHost(
            navController = navController,
            startDestination = Home.route,
            modifier = Modifier.padding(contentPadding),
        ) {
            composable(Home.route) {
                val catalogViewModel: CatalogViewModel =
                    viewModel(factory = CatalogViewModel.factory(container))
                val cartViewModel: CartViewModel =
                    viewModel(factory = CartViewModel.factory(container))
                HomeScreen(
                    viewModel = catalogViewModel,
                    cartViewModel = cartViewModel,
                    onBrowseCategories = { navController.navigateTo(Categories) },
                    onOpenCart = { navController.navigateTo(Cart) },
                    onOpenProduct = { product ->
                        navController.navigate(
                            ProductRoutes.productDetails(product.id, Home.route),
                        )
                    },
                    onOpenCategory = { category ->
                        navController.navigate(ProductRoutes.catalog(category.id))
                    },
                )
            }
            composable(Categories.route) {
                val catalogViewModel: CatalogViewModel =
                    viewModel(factory = CatalogViewModel.factory(container))
                CategoriesScreen(
                    viewModel = catalogViewModel,
                    onCategorySelected = { category ->
                        navController.navigate(ProductRoutes.catalog(category.id))
                    },
                )
            }
            composable(
                route = ProductRoutes.CatalogPattern,
                arguments = listOf(
                    navArgument("categoryId") { type = NavType.IntType },
                ),
            ) { entry ->
                val categoryId = entry.arguments?.getInt("categoryId") ?: 0
                val catalogViewModel: CatalogViewModel =
                    viewModel(factory = CatalogViewModel.factory(container))
                val cartViewModel: CartViewModel =
                    viewModel(factory = CartViewModel.factory(container))
                CatalogScreen(
                    categoryId = categoryId,
                    viewModel = catalogViewModel,
                    cartViewModel = cartViewModel,
                    onBack = { navController.popBackStack() },
                    onOpenProduct = { product ->
                        navController.navigate(
                            ProductRoutes.productDetails(product.id, Categories.route),
                        )
                    },
                )
            }
            composable(
                route = ProductRoutes.ProductDetailsPattern,
                arguments = listOf(
                    navArgument("productId") { type = NavType.IntType },
                    navArgument("source") {
                        type = NavType.StringType
                        defaultValue = Home.route
                    },
                ),
            ) { entry ->
                val productId = entry.arguments?.getInt("productId") ?: 0
                val catalogViewModel: CatalogViewModel =
                    viewModel(factory = CatalogViewModel.factory(container))
                val cartViewModel: CartViewModel =
                    viewModel(factory = CartViewModel.factory(container))
                ProductDetailsScreen(
                    productId = productId,
                    viewModel = catalogViewModel,
                    cartViewModel = cartViewModel,
                    onBack = { navController.popBackStack() },
                )
            }
            composable(Cart.route) {
                val cartViewModel: CartViewModel =
                    viewModel(factory = CartViewModel.factory(container))
                CartScreen(
                    viewModel = cartViewModel,
                    onBrowseCategories = { navController.navigateTo(Categories) },
                    onSignIn = { navController.navigateTo(Profile) },
                    onCheckout = { navController.navigate(ProductRoutes.Checkout) },
                )
            }
            composable(ProductRoutes.Checkout) {
                val checkoutViewModel: CheckoutViewModel =
                    viewModel(factory = CheckoutViewModel.factory(container))
                CheckoutScreen(
                    viewModel = checkoutViewModel,
                    onBack = { navController.popBackStack() },
                    onSignIn = { navController.navigateTo(Profile) },
                    onOrderPlaced = { orderId ->
                        // Remove the finished checkout from the Cart tab stack so the
                        // Cart tab opens the (now empty) bag, not the old form.
                        navController.popBackStack(ProductRoutes.Checkout, inclusive = true)
                        navController.navigateTo(Orders)
                        navController.navigate(ProductRoutes.orderDetails(orderId))
                    },
                )
            }
            composable(Orders.route) {
                val ordersViewModel: OrdersViewModel =
                    viewModel(factory = OrdersViewModel.factory(container))
                OrdersScreen(
                    viewModel = ordersViewModel,
                    onSignIn = { navController.navigateTo(Profile) },
                    onOpenOrder = { orderId ->
                        navController.navigate(ProductRoutes.orderDetails(orderId))
                    },
                    onShopNow = { navController.navigateTo(Home) },
                )
            }
            composable(
                route = ProductRoutes.OrderDetailsPattern,
                arguments = listOf(
                    navArgument("orderId") { type = NavType.IntType },
                ),
            ) { entry ->
                val orderId = entry.arguments?.getInt("orderId") ?: 0
                val detailsViewModel: OrderDetailsViewModel =
                    viewModel(factory = OrderDetailsViewModel.factory(container))
                OrderDetailsScreen(
                    orderId = orderId,
                    viewModel = detailsViewModel,
                    onBack = { navController.popBackStack() },
                    onSignIn = { navController.navigateTo(Profile) },
                    onPayOrder = {
                        navController.navigate(ProductRoutes.payment(orderId))
                    },
                )
            }
            composable(
                route = ProductRoutes.PaymentPattern,
                arguments = listOf(
                    navArgument("orderId") { type = NavType.IntType },
                ),
            ) { entry ->
                val orderId = entry.arguments?.getInt("orderId") ?: 0
                val paymentViewModel: PaymentViewModel =
                    viewModel(factory = PaymentViewModel.factory(container, orderId))
                PaymentScreen(
                    viewModel = paymentViewModel,
                    onBack = { navController.popBackStack() },
                    onSignIn = { navController.navigateTo(Profile) },
                    onDone = {
                        navController.popBackStack()
                    },
                )
            }
            composable(ProductRoutes.Addresses) {
                val addressesViewModel: AddressesViewModel =
                    viewModel(factory = AddressesViewModel.factory(container))
                AddressesScreen(
                    viewModel = addressesViewModel,
                    onBack = { navController.popBackStack() },
                    onSignIn = { navController.navigateTo(Profile) },
                )
            }
            composable(Profile.route) {
                val sessionViewModel: SessionViewModel =
                    viewModel(factory = SessionViewModel.factory(container))
                ProfileScreen(
                    sessionViewModel = sessionViewModel,
                    onOpenOrders = { navController.navigateTo(Orders) },
                    onOpenAddresses = { navController.navigate(ProductRoutes.Addresses) },
                )
            }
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
