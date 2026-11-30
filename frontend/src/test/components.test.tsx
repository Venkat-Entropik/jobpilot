import { ChakraProvider } from '@chakra-ui/react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { ConfirmDialog, ScoreBadge, TagInput } from '../components/common';

const wrap = (ui: React.ReactElement) => render(<ChakraProvider>{ui}</ChakraProvider>);

function Tags() {
  const [v, setV] = useState<string[]>([]);
  return <TagInput value={v} onChange={setV} aria-label="Skills" />;
}

describe('TagInput', () => {
  it('adds tags on Enter, splits commas, dedupes and removes', async () => {
    const u = userEvent.setup();
    wrap(<Tags />);
    const input = screen.getByLabelText('Skills');
    await u.type(input, 'React{Enter}');
    await u.type(input, 'Node, React{Enter}');
    expect(screen.getAllByText('React')).toHaveLength(1);
    expect(screen.getByText('Node')).toBeInTheDocument();
    await u.click(screen.getByLabelText('Remove Node'));
    expect(screen.queryByText('Node')).not.toBeInTheDocument();
  });
});

describe('ConfirmDialog', () => {
  it('calls onConfirm / onClose', async () => {
    const u = userEvent.setup();
    const onConfirm = vi.fn(), onClose = vi.fn();
    wrap(<ConfirmDialog isOpen onClose={onClose} onConfirm={onConfirm} title="Delete?" body="Sure?" confirmLabel="Yes" />);
    expect(await screen.findByText('Delete?')).toBeInTheDocument();
    await u.click(screen.getByText('Yes'));
    expect(onConfirm).toHaveBeenCalled();
    await u.click(screen.getByText('Cancel'));
    expect(onClose).toHaveBeenCalled();
  });
  it('disables confirm when confirmDisabled', async () => {
    wrap(<ConfirmDialog isOpen onClose={() => {}} onConfirm={() => {}} title="T" body="B" confirmLabel="Go" confirmDisabled />);
    expect(await screen.findByText('Go')).toBeDisabled();
  });
});

describe('ScoreBadge', () => {
  it('shows unscored and percent', () => {
    wrap(<><ScoreBadge score={null} /><ScoreBadge score={82} /></>);
    expect(screen.getByText('Unscored')).toBeInTheDocument();
    expect(screen.getByText('82%')).toBeInTheDocument();
  });
});
