import { Outlet, Route, Routes } from 'react-router';
import { Signed } from '../parts/shell.tsx';
import { Bench } from './bench.tsx';
import { ImportSheet } from './import.tsx';
import { Plan } from './plan.tsx';
import { Checkout, Choose, Upgrade } from './plans.tsx';
import { Prices } from './prices.tsx';
import { NotFound } from './public.tsx';
import { NewRecipe, RecipePage, Recipes } from './recipes.tsx';
import { Records } from './records.tsx';
import { History, Sales } from './sales.tsx';
import { ImportSales } from './sales-import.tsx';
import { Settings } from './settings.tsx';
import { Count, Shelf, ShelfItem } from './shelf.tsx';

/** Every page behind a shop, loaded as one piece, so a visitor to the public pages does not wait for it. */
export default function Inside() {
  return (
    <Routes>
      <Route element={<Signed><Outlet /></Signed>}>
        <Route path="/bench" element={<Bench />} />
        <Route path="/recipes" element={<Recipes />} />
        <Route path="/recipes/new" element={<NewRecipe />} />
        <Route path="/recipes/prices" element={<Prices />} />
        <Route path="/recipes/:id"element={<RecipePage />} />
        <Route path="/shelf" element={<Shelf />} />
        <Route path="/shelf/plan" element={<Plan />} />
        <Route path="/shelf/:id" element={<ShelfItem />} />
        <Route path="/count" element={<Count />} />
        <Route path="/sales" element={<Sales />} />
        <Route path="/sales/import" element={<ImportSales />} />
        <Route path="/history" element={<History />} />
        <Route path="/records" element={<Records />} />
        <Route path="/import" element={<ImportSheet />} />
        <Route path="/upgrade" element={<Upgrade />} />
        <Route path="/checkout" element={<Checkout />} />
        <Route path="/choose" element={<Choose />} />
        <Route path="/settings" element={<Settings />} />
      </Route>
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}
