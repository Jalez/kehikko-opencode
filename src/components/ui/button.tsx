import { Slot } from '@radix-ui/react-slot'
import { cva } from 'class-variance-authority'
import { buttonBase, buttonStyles, sessionButton } from 'kehikot-agent-kit/page/button'
import { cn } from '@/lib/utils'

export const buttonVariants = cva(buttonBase, buttonStyles)
export const Button = sessionButton(Slot, props => cn(buttonVariants(props)))
