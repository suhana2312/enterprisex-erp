import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { AiAssistantPanel } from '../src/components/AiAssistantPanel';

describe('EnterpriseX Frontend (Assessment 01)', () => {
  it('renders graceful degradation banner when AI is disabled', () => {
    render(<AiAssistantPanel enabled={false} />);
    expect(screen.getByText(/AI Assistant is disabled/i)).toBeDefined();
  });
});
