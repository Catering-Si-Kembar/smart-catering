"""
DS-04 Hybrid Synthetic Weekly Demand Generator for Catering Si Kembar

This script generates synthetic weekly demand data per menu using a hybrid approach:
1. Moving Block Bootstrap (MBB) for temporal pattern preservation
2. Hybrid Occurrence Adjustment for intermittent demand pattern
3. Controlled Random Perturbation with Gaussian noise
4. Domain Constraints for valid demand values

Data sources:
- data/raw/orders.csv
- data/raw/order_items.csv
- data/raw/menus.csv

Outputs:
- data/synthetic/forecasting/real_weekly_demand.csv
- data/synthetic/forecasting/synthetic_weekly_demand.csv
- data/synthetic/forecasting/augmented_weekly_demand.csv
- data/synthetic/forecasting/generation_report.json

Author: AI Assistant
Date: December 2026
Version: 1.0.0
"""

import json
import logging
from pathlib import Path
from typing import Dict, List, Tuple

import numpy as np
import pandas as pd

# Configure logging
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s'
)
logger = logging.getLogger(__name__)

# Configuration
CONFIG = {
    "random_seed": 42,
    "block_size": 3,
    "lambda_noise": 0.03,
    "occurrence_rate": 0.03,
    "augmentation_ratio": 1.0,
    "max_demand_factor": 1.5,
    "weekly_frequency": "W-MON",
    "train_ratio": 0.8
}

# File paths
BASE_DIR = Path(__file__).parent.parent
RAW_DATA_DIR = BASE_DIR / "raw"
OUTPUT_DIR = BASE_DIR / "synthetic" / "forecasting"

ORDERS_FILE = RAW_DATA_DIR / "orders.csv"
ORDER_ITEMS_FILE = RAW_DATA_DIR / "order_items.csv"
MENUS_FILE = RAW_DATA_DIR / "menus.csv"


def load_transaction_data() -> Tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame]:
    """
    Load transaction data from CSV files.
    
    Returns:
        Tuple of (orders, order_items, menus) DataFrames
    """
    logger.info("Loading transaction data...")
    
    # Load orders
    orders = pd.read_csv(ORDERS_FILE)
    logger.info(f"Loaded {len(orders)} orders from {ORDERS_FILE}")
    
    # Load order items
    order_items = pd.read_csv(ORDER_ITEMS_FILE)
    logger.info(f"Loaded {len(order_items)} order items from {ORDER_ITEMS_FILE}")
    
    # Load menus
    menus = pd.read_csv(MENUS_FILE)
    logger.info(f"Loaded {len(menus)} menus from {MENUS_FILE}")
    
    return orders, order_items, menus


def handle_known_anomalies(
    orders: pd.DataFrame,
    order_items: pd.DataFrame
) -> Tuple[pd.DataFrame, pd.DataFrame, List[str]]:
    """
    Handle known DS-02 anomalous transactions.
    
    According to kpi_definitions.md, there are 0 typo-10x anomalies in the current dataset.
    This function is included for completeness and future-proofing.
    
    Args:
        orders: Orders DataFrame
        order_items: Order items DataFrame
    
    Returns:
        Tuple of (filtered_orders, filtered_order_items, anomaly_list)
    """
    logger.info("Checking for known DS-02 anomalies...")
    
    # List of known anomalous order numbers from task specification
    known_anomalies = ["ORD-087", "ORD-207", "ORD-342", "ORD-743", "ORD-801"]
    
    # Check if any anomalies exist in the dataset
    anomalies_found = orders[orders['orderNumber'].isin(known_anomalies)]
    
    if len(anomalies_found) > 0:
        logger.warning(f"Found {len(anomalies_found)} known anomalous transactions")
        # Exclude anomalous orders
        orders_clean = orders[~orders['orderNumber'].isin(known_anomalies)].copy()
        
        # Exclude order items from anomalous orders
        anomalous_order_ids = anomalies_found['id'].tolist()
        order_items_clean = order_items[~order_items['orderId'].isin(anomalous_order_ids)].copy()
        
        logger.info(f"Excluded {len(anomalies_found)} anomalous orders")
        return orders_clean, order_items_clean, known_anomalies
    else:
        logger.info("No known anomalies found in dataset (consistent with DS-02 audit)")
        return orders.copy(), order_items.copy(), []


def build_weekly_demand(
    orders: pd.DataFrame,
    order_items: pd.DataFrame,
    menus: pd.DataFrame
) -> pd.DataFrame:
    """
    Aggregate transaction data into weekly demand per menu.
    
    Uses eventDate as the demand date, excludes CANCELLED orders,
    and aggregates portions by week (W-MON frequency) and menuId.
    
    Args:
        orders: Orders DataFrame
        order_items: Order items DataFrame
        menus: Menus DataFrame
    
    Returns:
        DataFrame with columns: week_start, menuId, menuName, demand (portions)
    """
    logger.info("Building weekly demand aggregation...")
    
    # Parse eventDate as datetime
    orders['eventDate'] = pd.to_datetime(orders['eventDate'])
    
    # Filter valid orders (exclude CANCELLED and DRAFT)
    valid_statuses = ['CONFIRMED', 'IN_PREPARATION', 'READY', 'DELIVERED']
    orders_valid = orders[orders['status'].isin(valid_statuses)].copy()
    logger.info(f"Filtered to {len(orders_valid)} valid orders (excluding CANCELLED/DRAFT)")
    
    # Join orders with order_items
    order_data = order_items.merge(
        orders_valid[['id', 'eventDate']],
        left_on='orderId',
        right_on='id',
        how='inner'
    )
    logger.info(f"Joined {len(order_data)} order items with valid orders")
    
    # Ensure we have all required columns
    if 'portion' not in order_data.columns:
        raise ValueError("Missing 'portion' column in order_items")
    
    # Convert eventDate to weekly period (W-MON: weeks ending on Monday)
    # Note: W-MON in pandas represents weeks ending on Monday
    order_data['week_start'] = order_data['eventDate'].dt.to_period(CONFIG['weekly_frequency']).dt.to_timestamp()
    
    # Aggregate demand by week and menu
    weekly_demand = order_data.groupby(['week_start', 'menuId', 'menuName'])['portion'].sum().reset_index()
    weekly_demand.rename(columns={'portion': 'demand'}, inplace=True)
    
    logger.info(f"Aggregated to {len(weekly_demand)} weekly demand records")
    
    # Get date range
    min_date = weekly_demand['week_start'].min()
    max_date = weekly_demand['week_start'].max()
    logger.info(f"Date range: {min_date.date()} to {max_date.date()}")
    
    # Create complete weekly date index
    all_weeks = pd.date_range(start=min_date, end=max_date, freq=CONFIG['weekly_frequency'])
    all_menus = menus[['id', 'name']].rename(columns={'id': 'menuId', 'name': 'menuName'})
    
    # Create Cartesian product of all weeks × all menus
    week_menu_combinations = pd.MultiIndex.from_product(
        [all_weeks, all_menus['menuId']],
        names=['week_start', 'menuId']
    ).to_frame(index=False)
    
    # Add menu names
    week_menu_combinations = week_menu_combinations.merge(
        all_menus,
        on='menuId',
        how='left'
    )
    
    # Merge with actual demand and fill missing with zero
    complete_demand = week_menu_combinations.merge(
        weekly_demand,
        on=['week_start', 'menuId', 'menuName'],
        how='left'
    )
    complete_demand['demand'] = complete_demand['demand'].fillna(0).astype(int)
    
    logger.info(f"Created complete weekly demand matrix: {len(complete_demand)} records")
    logger.info(f"Number of weeks: {len(all_weeks)}, Number of menus: {len(all_menus)}")
    logger.info(f"Zero-demand ratio: {(complete_demand['demand'] == 0).mean():.2%}")
    
    return complete_demand


def chronological_split(
    weekly_demand: pd.DataFrame,
    train_ratio: float = 0.8
) -> Tuple[pd.DataFrame, pd.DataFrame]:
    """
    Split weekly demand data chronologically into train and test sets.
    
    Args:
        weekly_demand: Complete weekly demand DataFrame
        train_ratio: Proportion of data for training (default: 0.8)
    
    Returns:
        Tuple of (train_data, test_data)
    """
    logger.info("Performing chronological train/test split...")
    
    # Get unique sorted weeks
    unique_weeks = sorted(weekly_demand['week_start'].unique())
    n_weeks = len(unique_weeks)
    split_idx = int(n_weeks * train_ratio)
    
    train_weeks = unique_weeks[:split_idx]
    test_weeks = unique_weeks[split_idx:]
    
    train_data = weekly_demand[weekly_demand['week_start'].isin(train_weeks)].copy()
    test_data = weekly_demand[weekly_demand['week_start'].isin(test_weeks)].copy()
    
    logger.info(f"Split: {len(train_weeks)} training weeks, {len(test_weeks)} test weeks")
    logger.info(f"Training data: {len(train_data)} records")
    logger.info(f"Test data: {len(test_data)} records")
    
    return train_data, test_data


def moving_block_bootstrap(
    train_data: pd.DataFrame,
    block_size: int,
    rng: np.random.Generator
) -> pd.DataFrame:
    """
    Apply Moving Block Bootstrap to resample weekly demand data.
    
    Samples consecutive blocks of weeks, preserving temporal order within blocks,
    and samples complete weekly rows across all menus together.
    
    Args:
        train_data: Training weekly demand DataFrame
        block_size: Number of consecutive weeks per block
        rng: NumPy random generator
    
    Returns:
        Bootstrapped demand DataFrame with same shape as train_data
    """
    logger.info(f"Applying Moving Block Bootstrap with block_size={block_size}...")
    
    # Get unique sorted weeks
    unique_weeks = sorted(train_data['week_start'].unique())
    n_weeks = len(unique_weeks)
    
    # Calculate number of blocks needed
    n_blocks = int(np.ceil(n_weeks / block_size))
    
    # Sample block start positions
    max_start = n_weeks - block_size + 1
    if max_start < 1:
        # If dataset is too small, just resample the whole thing
        logger.warning(f"Dataset too small for block_size={block_size}, using entire dataset")
        block_starts = [0]
        n_blocks = 1
    else:
        block_starts = rng.integers(0, max_start, size=n_blocks)
    
    # Collect bootstrapped weeks
    bootstrapped_weeks = []
    for start in block_starts:
        end = min(start + block_size, n_weeks)
        block_weeks = unique_weeks[start:end]
        bootstrapped_weeks.extend(block_weeks)
    
    # Trim to exact number of weeks needed
    bootstrapped_weeks = bootstrapped_weeks[:n_weeks]
    
    # Create mapping from original weeks to new weeks
    week_mapping = {old_week: new_week for old_week, new_week in zip(bootstrapped_weeks, unique_weeks)}
    
    # Sample data for bootstrapped weeks
    sampled_data = []
    for old_week, new_week in week_mapping.items():
        week_data = train_data[train_data['week_start'] == old_week].copy()
        week_data['week_start'] = new_week
        sampled_data.append(week_data)
    
    bootstrapped_data = pd.concat(sampled_data, ignore_index=True)
    
    logger.info(f"Bootstrapped {len(bootstrapped_data)} records using {n_blocks} blocks")
    
    return bootstrapped_data


def adjust_occurrence(
    bootstrapped_data: pd.DataFrame,
    train_data: pd.DataFrame,
    occurrence_rate: float,
    rng: np.random.Generator
) -> Tuple[pd.DataFrame, int]:
    """
    Apply Hybrid Occurrence Adjustment to preserve intermittent demand pattern.
    
    With small probability, zero-demand observations may become positive and vice versa.
    New positive demand values are sampled from historical positive demand of the same menu.
    
    Args:
        bootstrapped_data: Bootstrapped demand DataFrame
        train_data: Original training data for donor selection
        occurrence_rate: Probability of occurrence state change
        rng: NumPy random generator
    
    Returns:
        Tuple of (adjusted_data, number_of_changes)
    """
    logger.info(f"Applying Hybrid Occurrence Adjustment with occurrence_rate={occurrence_rate}...")
    
    adjusted_data = bootstrapped_data.copy()
    n_changes = 0
    
    # For each menu, get historical positive demand values
    menu_positive_demand = {}
    for menu_id in train_data['menuId'].unique():
        menu_demand = train_data[train_data['menuId'] == menu_id]['demand']
        positive_values = menu_demand[menu_demand > 0].values
        if len(positive_values) > 0:
            menu_positive_demand[menu_id] = positive_values
    
    # Apply occurrence adjustment
    for idx in adjusted_data.index:
        if rng.random() < occurrence_rate:
            menu_id = adjusted_data.loc[idx, 'menuId']
            current_demand = adjusted_data.loc[idx, 'demand']
            
            if current_demand == 0:
                # Try to activate zero demand
                if menu_id in menu_positive_demand:
                    # Sample from historical positive demand
                    new_demand = rng.choice(menu_positive_demand[menu_id])
                    adjusted_data.loc[idx, 'demand'] = new_demand
                    n_changes += 1
            else:
                # Deactivate positive demand to zero
                adjusted_data.loc[idx, 'demand'] = 0
                n_changes += 1
    
    logger.info(f"Made {n_changes} occurrence state changes ({n_changes/len(adjusted_data):.2%})")
    
    return adjusted_data, n_changes


def apply_random_perturbation(
    demand_data: pd.DataFrame,
    lambda_noise: float,
    rng: np.random.Generator
) -> pd.DataFrame:
    """
    Apply multiplicative Gaussian noise to positive demand values.
    
    Formula: D_augmented = D_bootstrap × (1 + λ × ε)
    where ε ~ Normal(0, 1)
    
    Args:
        demand_data: Demand DataFrame
        lambda_noise: Noise intensity parameter
        rng: NumPy random generator
    
    Returns:
        Perturbed demand DataFrame
    """
    logger.info(f"Applying random perturbation with lambda_noise={lambda_noise}...")
    
    perturbed_data = demand_data.copy()
    
    # Apply noise only to positive demand
    positive_mask = perturbed_data['demand'] > 0
    n_positive = positive_mask.sum()
    
    if n_positive > 0:
        # Generate Gaussian noise
        noise = rng.standard_normal(n_positive)
        
        # Apply multiplicative perturbation
        perturbed_data.loc[positive_mask, 'demand'] = (
            perturbed_data.loc[positive_mask, 'demand'] * (1 + lambda_noise * noise)
        )
    
    logger.info(f"Applied perturbation to {n_positive} positive demand values")
    
    return perturbed_data


def apply_domain_constraints(
    perturbed_data: pd.DataFrame,
    train_data: pd.DataFrame,
    max_demand_factor: float
) -> Tuple[pd.DataFrame, int]:
    """
    Apply domain constraints to ensure valid demand values.
    
    Constraints:
    - Non-negative values
    - Integer portions only
    - Positive demand must be at least 1
    - Menu-specific maximum demand limits
    
    Args:
        perturbed_data: Perturbed demand DataFrame
        train_data: Training data for historical maximum calculation
        max_demand_factor: Factor for maximum demand limit
    
    Returns:
        Tuple of (constrained_data, number_of_clipped_values)
    """
    logger.info(f"Applying domain constraints with max_demand_factor={max_demand_factor}...")
    
    constrained_data = perturbed_data.copy()
    n_clipped = 0
    
    # Calculate menu-specific maximum demand
    menu_max_demand = train_data.groupby('menuId')['demand'].max() * max_demand_factor
    
    for menu_id, max_demand in menu_max_demand.items():
        menu_mask = constrained_data['menuId'] == menu_id
        
        # Clip to maximum
        original_values = constrained_data.loc[menu_mask, 'demand'].copy()
        constrained_data.loc[menu_mask, 'demand'] = constrained_data.loc[menu_mask, 'demand'].clip(upper=max_demand)
        
        # Count clipped values
        n_clipped += (constrained_data.loc[menu_mask, 'demand'] != original_values).sum()
    
    # Ensure non-negative
    constrained_data['demand'] = constrained_data['demand'].clip(lower=0)
    
    # Round to integers
    constrained_data['demand'] = constrained_data['demand'].round().astype(int)
    
    # Ensure positive demand is at least 1 (preserve zero as zero)
    positive_mask = constrained_data['demand'] > 0
    constrained_data.loc[positive_mask, 'demand'] = constrained_data.loc[positive_mask, 'demand'].clip(lower=1)
    
    logger.info(f"Clipped {n_clipped} values to menu-specific maximum")
    logger.info(f"Final zero-demand ratio: {(constrained_data['demand'] == 0).mean():.2%}")
    
    return constrained_data, n_clipped


def generate_synthetic_demand(
    train_data: pd.DataFrame,
    config: Dict
) -> Tuple[pd.DataFrame, Dict]:
    """
    Generate synthetic weekly demand data using the hybrid approach.
    
    Args:
        train_data: Training weekly demand DataFrame
        config: Configuration dictionary
    
    Returns:
        Tuple of (synthetic_demand, generation_stats)
    """
    logger.info("Generating synthetic demand data...")
    
    # Initialize random generator
    rng = np.random.default_rng(config['random_seed'])
    
    # Statistics tracking
    stats = {}
    
    # Step 1: Moving Block Bootstrap
    bootstrapped_data = moving_block_bootstrap(
        train_data,
        block_size=config['block_size'],
        rng=rng
    )
    stats['original_zero_ratio'] = float((train_data['demand'] == 0).mean())
    stats['bootstrapped_zero_ratio'] = float((bootstrapped_data['demand'] == 0).mean())
    
    # Step 2: Hybrid Occurrence Adjustment
    occurrence_adjusted, n_occurrence_changes = adjust_occurrence(
        bootstrapped_data,
        train_data,
        occurrence_rate=config['occurrence_rate'],
        rng=rng
    )
    stats['occurrence_changes'] = n_occurrence_changes
    stats['occurrence_adjusted_zero_ratio'] = float((occurrence_adjusted['demand'] == 0).mean())
    
    # Step 3: Random Perturbation
    perturbed_data = apply_random_perturbation(
        occurrence_adjusted,
        lambda_noise=config['lambda_noise'],
        rng=rng
    )
    
    # Step 4: Domain Constraints
    synthetic_demand, n_clipped = apply_domain_constraints(
        perturbed_data,
        train_data,
        max_demand_factor=config['max_demand_factor']
    )
    stats['clipped_values'] = n_clipped
    stats['synthetic_zero_ratio'] = float((synthetic_demand['demand'] == 0).mean())
    
    # Add synthetic marker
    synthetic_demand['is_synthetic'] = True
    synthetic_demand['replicate_id'] = 1
    
    # Calculate final statistics
    stats['synthetic_demand_min'] = int(synthetic_demand['demand'].min())
    stats['synthetic_demand_max'] = int(synthetic_demand['demand'].max())
    stats['synthetic_demand_mean'] = float(synthetic_demand['demand'].mean())
    stats['synthetic_demand_median'] = float(synthetic_demand['demand'].median())
    stats['synthetic_total_portions'] = int(synthetic_demand['demand'].sum())
    
    logger.info("Synthetic demand generation complete")
    
    return synthetic_demand, stats


def save_generation_report(
    train_data: pd.DataFrame,
    test_data: pd.DataFrame,
    synthetic_demand: pd.DataFrame,
    generation_stats: Dict,
    config: Dict,
    anomalies_handled: List[str],
    output_file: Path
) -> None:
    """
    Save generation report as JSON.
    
    Args:
        train_data: Training data
        test_data: Test data
        synthetic_demand: Generated synthetic demand
        generation_stats: Generation statistics
        config: Configuration dictionary
        anomalies_handled: List of handled anomaly order numbers
        output_file: Output file path
    """
    logger.info("Generating report...")
    
    # Get date ranges
    all_weeks = sorted(pd.concat([train_data, test_data])['week_start'].unique())
    min_date = min(all_weeks)
    max_date = max(all_weeks)
    
    # Count menus
    n_menus = train_data['menuId'].nunique()
    
    # Build report
    report = {
        "generation_metadata": {
            "script_version": "1.0.0",
            "generation_date": pd.Timestamp.now().isoformat(),
            "random_seed": config['random_seed'],
            "disclaimer": "This is synthetic data for DS-04 forecasting training augmentation. "
                         "It does NOT represent real transactions and should NOT be used as "
                         "operational performance claims."
        },
        "generation_parameters": {
            "block_size": config['block_size'],
            "lambda_noise": config['lambda_noise'],
            "occurrence_rate": config['occurrence_rate'],
            "augmentation_ratio": config['augmentation_ratio'],
            "max_demand_factor": config['max_demand_factor'],
            "weekly_frequency": config['weekly_frequency'],
            "train_ratio": config['train_ratio']
        },
        "data_summary": {
            "source_date_range": {
                "start": min_date.isoformat(),
                "end": max_date.isoformat()
            },
            "total_weeks": int(len(all_weeks)),
            "train_weeks": int(len(train_data['week_start'].unique())),
            "test_weeks": int(len(test_data['week_start'].unique())),
            "num_menus": int(n_menus),
            "original_observations": int(len(train_data)),
            "synthetic_observations": int(len(synthetic_demand))
        },
        "anomaly_treatment": {
            "known_anomalies": ["ORD-087", "ORD-207", "ORD-342", "ORD-743", "ORD-801"],
            "anomalies_found": anomalies_handled,
            "anomalies_excluded": len(anomalies_handled),
            "note": "According to DS-02 audit, current dataset has 0 typo-10x anomalies"
        },
        "demand_statistics": {
            "original": {
                "zero_demand_ratio": generation_stats['original_zero_ratio'],
                "total_portions": int(train_data['demand'].sum()),
                "mean_demand": float(train_data['demand'].mean()),
                "median_demand": float(train_data['demand'].median()),
                "max_demand": int(train_data['demand'].max())
            },
            "synthetic": {
                "zero_demand_ratio": generation_stats['synthetic_zero_ratio'],
                "total_portions": generation_stats['synthetic_total_portions'],
                "mean_demand": generation_stats['synthetic_demand_mean'],
                "median_demand": generation_stats['synthetic_demand_median'],
                "max_demand": generation_stats['synthetic_demand_max']
            }
        },
        "generation_process": {
            "occurrence_changes": int(generation_stats['occurrence_changes']),
            "clipped_values": int(generation_stats['clipped_values']),
            "occurrence_adjusted_zero_ratio": float(generation_stats['occurrence_adjusted_zero_ratio'])
        }
    }
    
    # Save report
    with open(output_file, 'w') as f:
        json.dump(report, f, indent=2)
    
    logger.info(f"Report saved to {output_file}")


def main():
    """Main execution function."""
    logger.info("=" * 80)
    logger.info("DS-04 Hybrid Synthetic Weekly Demand Generator")
    logger.info("=" * 80)
    logger.info(f"Configuration: {CONFIG}")
    logger.info("")
    
    # Create output directory
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    logger.info(f"Output directory: {OUTPUT_DIR}")
    logger.info("")
    
    # Step 1: Load transaction data
    orders, order_items, menus = load_transaction_data()
    logger.info("")
    
    # Step 2: Handle known anomalies
    orders_clean, order_items_clean, anomalies_handled = handle_known_anomalies(orders, order_items)
    logger.info("")
    
    # Step 3: Build weekly demand
    weekly_demand = build_weekly_demand(orders_clean, order_items_clean, menus)
    logger.info("")
    
    # Step 4: Chronological split
    train_data, test_data = chronological_split(weekly_demand, CONFIG['train_ratio'])
    logger.info("")
    
    # Step 5: Generate synthetic demand from training data only
    synthetic_demand, generation_stats = generate_synthetic_demand(train_data, CONFIG)
    logger.info("")
    
    # Step 6: Create augmented dataset
    train_data_marked = train_data.copy()
    train_data_marked['is_synthetic'] = False
    train_data_marked['replicate_id'] = 0
    
    augmented_demand = pd.concat([train_data_marked, synthetic_demand], ignore_index=True)
    augmented_demand = augmented_demand.sort_values(['week_start', 'menuId', 'replicate_id'])
    logger.info(f"Created augmented dataset: {len(augmented_demand)} records")
    logger.info("")
    
    # Step 7: Save outputs
    logger.info("Saving output files...")
    
    # Save real weekly demand (all data, train + test)
    real_demand_output = weekly_demand.copy()
    real_demand_output['is_synthetic'] = False
    real_demand_output.to_csv(OUTPUT_DIR / "real_weekly_demand.csv", index=False)
    logger.info(f"Saved real_weekly_demand.csv ({len(real_demand_output)} records)")
    
    # Save synthetic weekly demand
    synthetic_output = synthetic_demand[['week_start', 'menuId', 'menuName', 'demand', 'is_synthetic', 'replicate_id']]
    synthetic_output.to_csv(OUTPUT_DIR / "synthetic_weekly_demand.csv", index=False)
    logger.info(f"Saved synthetic_weekly_demand.csv ({len(synthetic_output)} records)")
    
    # Save augmented weekly demand
    augmented_output = augmented_demand[['week_start', 'menuId', 'menuName', 'demand', 'is_synthetic', 'replicate_id']]
    augmented_output.to_csv(OUTPUT_DIR / "augmented_weekly_demand.csv", index=False)
    logger.info(f"Saved augmented_weekly_demand.csv ({len(augmented_output)} records)")
    
    # Save generation report
    save_generation_report(
        train_data,
        test_data,
        synthetic_demand,
        generation_stats,
        CONFIG,
        anomalies_handled,
        OUTPUT_DIR / "generation_report.json"
    )
    logger.info("")
    
    # Final summary
    logger.info("=" * 80)
    logger.info("GENERATION COMPLETE")
    logger.info("=" * 80)
    logger.info(f"Total weeks in dataset: {weekly_demand['week_start'].nunique()}")
    logger.info(f"Training weeks: {train_data['week_start'].nunique()}")
    logger.info(f"Test weeks: {test_data['week_start'].nunique()}")
    logger.info(f"Number of menus: {weekly_demand['menuId'].nunique()}")
    logger.info(f"Original training observations: {len(train_data)}")
    logger.info(f"Synthetic observations generated: {len(synthetic_demand)}")
    logger.info(f"Augmented dataset size: {len(augmented_demand)}")
    logger.info("")
    logger.info("Output files:")
    logger.info(f"  - {OUTPUT_DIR / 'real_weekly_demand.csv'}")
    logger.info(f"  - {OUTPUT_DIR / 'synthetic_weekly_demand.csv'}")
    logger.info(f"  - {OUTPUT_DIR / 'augmented_weekly_demand.csv'}")
    logger.info(f"  - {OUTPUT_DIR / 'generation_report.json'}")
    logger.info("=" * 80)


if __name__ == "__main__":
    main()
