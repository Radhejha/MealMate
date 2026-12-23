import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { ApiError } from '../api';
import { aiPick, planWith } from '../test-data';
import { ErrorView } from './ErrorView';
import { ResultView } from './ResultView';

describe('ResultView', () => {
  it('shows an AI pick with kcal and protein from the recipe data, the why and the tweak', () => {
    render(<ResultView result={planWith(aiPick)} />);
    const card = screen.getByRole('article', { name: 'Korean Candy Chicken' });
    expect(within(card).getByText('AI pick')).toBeInTheDocument();
    expect(within(card).queryByText('Fallback pick')).not.toBeInTheDocument();
    expect(card).toHaveTextContent('671 kcal · 57 g protein per serving');
    expect(card).toHaveTextContent(aiPick.why);
    expect(card).toHaveTextContent(aiPick.tweak);
    expect(within(card).getByRole('img', { name: 'Korean Candy Chicken' })).toBeInTheDocument();
    expect(within(card).getByRole('link', { name: /Open the full recipe/ })).toHaveAttribute('target', '_blank');
  });

  it('marks a rule-based pick as "Fallback pick" and shows the warning', () => {
    const fallback = { ...aiPick, recipeId: 730914, why: 'Closest match.', tweak: 'Add vegetables.', source: 'fallback' as const, promptVersion: null };
    const plan = planWith(fallback, { shoppingList: ['tomato'] });
    plan.meta.warnings = ['ai-service failed (UPSTREAM_TIMEOUT: ai-service did not answer within 30000 ms); used the rule-based pick'];
    render(<ResultView result={plan} />);
    const card = screen.getByRole('article', { name: 'Basil Infused Balsamic Oven Baked Chicken' });
    expect(within(card).getByText('Fallback pick')).toBeInTheDocument();
    expect(within(card).queryByText('AI pick')).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('ai-service failed (UPSTREAM_TIMEOUT');
  });

  it('labels mock data as "Example pick"', () => {
    render(<ResultView result={planWith({ ...aiPick, source: 'mock', promptVersion: null })} />);
    expect(screen.getByText('Example pick')).toBeInTheDocument();
  });

  it('shows the shopping list, the product nutrition and the other recipes', () => {
    render(<ResultView result={planWith(aiPick)} />);
    const shopping = screen.getByRole('region', { name: 'Shopping list' });
    expect(within(shopping).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['eggs', 'soy sauce', 'sesame seeds']);
    const products = screen.getByRole('region', { name: 'Your scanned products' });
    expect(within(products).getByRole('rowheader')).toHaveTextContent('Yogurt Greek Style · Pilos');
    expect(within(products).getAllByRole('cell').map((c) => c.textContent)).toEqual(['121 ', '4.6 g', '3.2 g', '10 g', 'c']);
    const others = screen.getByRole('region', { name: 'Other recipes' });
    expect(others).toHaveTextContent('Basil Infused Balsamic Oven Baked Chicken');
    expect(others).not.toHaveTextContent('Korean Candy Chicken');
  });

  it('shows the message when no recipe matched', () => {
    render(<ResultView result={planWith(null, { candidates: [], shoppingList: [], message: 'No recipes found for these fridge items.' })} />);
    expect(screen.getByText('No recipes found for these fridge items.')).toBeInTheDocument();
    expect(screen.queryByRole('article')).not.toBeInTheDocument();
  });

  it('has a collapsed "Under the hood" panel with request id, times and sources', async () => {
    const user = userEvent.setup();
    const { container } = render(<ResultView result={planWith(aiPick)} />);
    const details = container.querySelector('details')!;
    expect(details).not.toHaveAttribute('open');
    await user.click(screen.getByText('Under the hood'));
    expect(details).toHaveAttribute('open');
    expect(details).toHaveTextContent('web-test-1');
    expect(details).toHaveTextContent('1348 ms');
    const rows = within(details).getAllByRole('row').slice(1);
    expect(rows.map((r) => r.textContent)).toEqual([
      'recipe-serviceSpoonacular333 msreal1',
      'food-serviceOpen Food Facts167 mscache1',
      'ai-serviceGoogle Gemini1012 msreal1',
    ]);
  });
});

describe('ErrorView', () => {
  it('shows a friendly message, the failing service and the request id', () => {
    const err = new ApiError(
      503,
      { error: { code: 'UPSTREAM_QUOTA_EXCEEDED', message: 'Spoonacular daily quota is used up (HTTP 402)', service: 'recipe-service', requestId: 'web-q-1' } },
      'quota',
    );
    render(<ErrorView error={err} />);
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('daily quota of the recipe database is used up');
    expect(alert).toHaveTextContent('recipe-service');
    expect(alert).toHaveTextContent('web-q-1');
  });

  it('explains that the gateway cannot be reached when there is no ErrorResponse', () => {
    render(<ErrorView error={new ApiError(0, null, 'The MealMate gateway cannot be reached. Is it running (npm run dev)?')} />);
    expect(screen.getByRole('alert')).toHaveTextContent('The MealMate gateway cannot be reached');
    expect(screen.queryByText('Failed service')).not.toBeInTheDocument();
  });
});
