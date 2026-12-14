import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { RadioGroup } from './RadioGroup';

describe('ui/RadioGroup', () => {
  const options = [
    { id: '1', value: 1, title: 'Test 1' },
    { id: '2', value: 2, title: 'Test 2' },
  ];
  const defaultProps = {
    activeId: options[0]!.id,
    options,
    onChange: () => {},
  };

  test('should render component', () => {
    render(
      <RadioGroup {...defaultProps}>
        <RadioGroup.Option option={options[0]!} />
        <RadioGroup.Option option={options[1]!} />
      </RadioGroup>,
    );

    const items = screen.getAllByRole('radio');
    expect(items).toHaveLength(2);
  });

  test('should call onChange', async () => {
    const spyChange = jest.fn();
    render(
      <RadioGroup {...defaultProps} onChange={spyChange}>
        <RadioGroup.Option option={options[0]!} />
        <RadioGroup.Option option={options[1]!} />
      </RadioGroup>,
    );

    const item = screen.getByRole('radio', { checked: false });
    await act(async () => item.click());

    expect(spyChange).toBeCalledWith({ id: options[1]!.id, value: options[1]!.value });
  });

  test('should change active value', async () => {
    const { rerender } = render(
      <RadioGroup {...defaultProps}>
        <RadioGroup.Option option={options[0]!} />
        <RadioGroup.Option option={options[1]!} />
      </RadioGroup>,
    );

    let items = screen.getAllByRole('radio');
    expect(items[0]!).toBeChecked();
    expect(items[1]!).not.toBeChecked();

    rerender(
      <RadioGroup {...defaultProps} activeId={options[1]!.id}>
        <RadioGroup.Option option={options[0]!} />
        <RadioGroup.Option option={options[1]!} />
      </RadioGroup>,
    );

    items = screen.getAllByRole('radio');
    expect(items[0]!).not.toBeChecked();
    expect(items[1]!).toBeChecked();
  });

  test('should leave Space and the arrows to a field nested in an option', async () => {
    const user = userEvent.setup();
    const spyChange = jest.fn();
    render(
      <RadioGroup {...defaultProps} onChange={spyChange}>
        <RadioGroup.Option option={options[0]!}>
          <input />
        </RadioGroup.Option>
        <RadioGroup.Option option={options[1]!} />
      </RadioGroup>,
    );

    const field = screen.getByRole('textbox');
    await user.type(field, 'two words{ArrowDown}{ArrowLeft}');

    expect(field).toHaveValue('two words');
    expect(field).toHaveFocus();
    expect(spyChange).not.toBeCalled();
  });

  test('should still switch the option with the arrows pressed on the option itself', async () => {
    const user = userEvent.setup();
    const spyChange = jest.fn();
    render(
      <RadioGroup {...defaultProps} onChange={spyChange}>
        <RadioGroup.Option option={options[0]!}>
          <input />
        </RadioGroup.Option>
        <RadioGroup.Option option={options[1]!} />
      </RadioGroup>,
    );

    act(() => screen.getByRole('radio', { checked: true }).focus());
    await user.keyboard('{ArrowDown}');

    expect(spyChange).toBeCalledWith({ id: options[1]!.id, value: options[1]!.value });
  });
});
