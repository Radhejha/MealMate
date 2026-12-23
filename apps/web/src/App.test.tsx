import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { api, ApiError } from './api';
import { aiPick, planWith, product } from './test-data';

// The API is mocked: these tests never call the gateway.
vi.mock('./api', async (importOriginal) => {
  const real = await importOriginal<typeof import('./api')>();
  return { ...real, api: { mealPlan: vi.fn(), searchProducts: vi.fn(), getProduct: vi.fn() } };
});
const mocked = vi.mocked(api);

beforeEach(() => {
  vi.resetAllMocks();
  mocked.searchProducts.mockResolvedValue([]);
});

const nameInput = () => screen.getByRole('combobox', { name: 'Add by name' });

async function addByName(user: ReturnType<typeof userEvent.setup>, name: string) {
  await user.type(nameInput(), name);
  await user.keyboard('{Enter}');
}

describe('form', () => {
  it('starts with the default goal: lunch, 600 kcal, no max, 45 g protein', () => {
    render(<App />);
    expect(screen.getByLabelText('Meal type')).toHaveValue('lunch');
    expect(screen.getByLabelText('Target (kcal)')).toHaveValue(600);
    expect(screen.getByLabelText(/Max \(kcal\)/)).toHaveValue(null);
    expect(screen.getByLabelText('Min protein (g)')).toHaveValue(45);
    expect(screen.getByRole('button', { name: 'Find my meal' })).toBeEnabled();
  });

  it('adds fridge items as chips with Enter and removes them with the keyboard', async () => {
    const user = userEvent.setup();
    render(<App />);
    await addByName(user, 'chicken breast');
    await addByName(user, 'rice');
    const chips = screen.getByRole('list', { name: 'Items in my fridge' });
    expect(within(chips).getAllByRole('listitem')).toHaveLength(2);
    expect(nameInput()).toHaveValue('');

    screen.getByRole('button', { name: 'Remove rice' }).focus();
    await user.keyboard('{Enter}');
    expect(within(chips).getAllByRole('listitem')).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Remove rice' })).not.toBeInTheDocument();
  });

  it('shows product suggestions and keeps the typed word as the name, with the barcode', async () => {
    mocked.searchProducts.mockResolvedValue([product]);
    const user = userEvent.setup();
    render(<App />);
    await user.type(nameInput(), 'yogurt');
    const option = await screen.findByRole('option', { name: /Yogurt Greek Style · Pilos/ });
    expect(mocked.searchProducts).toHaveBeenLastCalledWith('yogurt', expect.any(AbortSignal));
    await user.keyboard('{ArrowDown}{ArrowDown}');
    expect(option).toHaveAttribute('aria-selected', 'true');
    await user.keyboard('{Enter}');
    const chip = within(screen.getByRole('list', { name: 'Items in my fridge' })).getByRole('listitem');
    expect(chip).toHaveTextContent('yogurt· Yogurt Greek Style(20047559)');
  });

  it('adds a product by barcode, and explains an unknown barcode', async () => {
    mocked.getProduct.mockResolvedValueOnce(product).mockRejectedValueOnce(
      new ApiError(404, { error: { code: 'PRODUCT_NOT_FOUND', message: 'No product found', service: 'food-service', requestId: 'x' } }, 'No product found'),
    );
    const user = userEvent.setup();
    render(<App />);
    const barcode = screen.getByLabelText('Add by barcode');
    await user.type(barcode, '20047559{Enter}');
    expect(await screen.findByText('Yogurt Greek Style')).toBeInTheDocument();
    await user.type(barcode, '4006040000003{Enter}');
    expect(await screen.findByRole('alert')).toHaveTextContent('No product found for 4006040000003');
    await user.clear(barcode);
    await user.type(barcode, '12ab{Enter}');
    expect(screen.getByRole('alert')).toHaveTextContent('A barcode has 8 to 14 digits.');
    expect(mocked.getProduct).toHaveBeenCalledTimes(2);
  });

  it('does not send a request without fridge items or with an invalid goal', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: 'Find my meal' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Add at least one item to your fridge.');

    await addByName(user, 'rice');
    await user.type(screen.getByLabelText(/Max \(kcal\)/), '400');
    await user.click(screen.getByRole('button', { name: 'Find my meal' }));
    expect(screen.getByRole('alert')).toHaveTextContent('at least as high as the target');
    expect(mocked.mealPlan).not.toHaveBeenCalled();
  });

  it('sends the request with a request id, shows a loading state, then the AI pick', async () => {
    let resolve!: (v: ReturnType<typeof planWith>) => void;
    mocked.mealPlan.mockReturnValue(new Promise((r) => (resolve = r)));
    const user = userEvent.setup();
    render(<App />);
    await addByName(user, 'chicken breast');
    await user.click(screen.getByRole('button', { name: 'Find my meal' }));

    const busy = screen.getByRole('button', { name: 'Finding your meal…' });
    expect(busy).toBeDisabled();
    const [request, requestId] = mocked.mealPlan.mock.calls[0]!;
    expect(request).toEqual({
      fridgeItems: [{ name: 'chicken breast' }],
      goal: { mealType: 'lunch', targetKcal: 600, minProteinG: 45 },
    });
    expect(requestId).toMatch(/^web-[a-z0-9]+-[a-z0-9]+$/);

    resolve(planWith(aiPick));
    expect(await screen.findByRole('heading', { name: 'Korean Candy Chicken', level: 2 })).toBeInTheDocument();
    expect(screen.getByText('AI pick')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Find my meal' })).toBeEnabled();
  });

  it('shows the error view when the gateway answers with an ErrorResponse', async () => {
    mocked.mealPlan.mockRejectedValue(
      new ApiError(
        503,
        { error: { code: 'UPSTREAM_UNAVAILABLE', message: 'recipe-service is not reachable at http://127.0.0.1:4002', service: 'recipe-service', requestId: 'web-err-1' } },
        'recipe-service is not reachable',
      ),
    );
    const user = userEvent.setup();
    render(<App />);
    await addByName(user, 'rice');
    await user.click(screen.getByRole('button', { name: 'Find my meal' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('recipe-service is not reachable right now');
    expect(alert).toHaveTextContent('UPSTREAM_UNAVAILABLE');
    expect(alert).toHaveTextContent('web-err-1');
  });
});

describe('product suggestions', () => {
  it('says so when suggestions are unavailable, and adding by name still works', async () => {
    mocked.searchProducts.mockRejectedValue(
      new ApiError(429, { error: { code: 'UPSTREAM_RATE_LIMITED', message: 'Too many', service: 'food-service', requestId: 'x' } }, 'Too many'),
    );
    const user = userEvent.setup();
    render(<App />);
    await user.type(nameInput(), 'skyr');
    await waitFor(() => expect(screen.getByText(/Product suggestions unavailable/)).toBeInTheDocument());
    await user.keyboard('{Enter}');
    expect(within(screen.getByRole('list', { name: 'Items in my fridge' })).getByRole('listitem')).toHaveTextContent('skyr');
  });
});
