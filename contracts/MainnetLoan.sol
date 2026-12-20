// SPDX-License-Identifier: MIT
pragma solidity 0.9.0;

interface VaultStatus {
    function ready() external view returns(bool);
    function phase() external view returns(uint8);
}

interface TrialToken {
    function balanceOf(address who) external view returns (uint256);
    function transfer(address to, uint256 n) external returns (bool);
    function transferFrom(address from, address to, uint256 n) external returns (bool);
}

/// A single fixed-size loan between two named accounts on BNB Chain.
/// Only the deploying ZECNB vault can supply the non-transferable collateral.
/// No manager, price oracle, early liquidation, renewal, or arbitrary withdrawal.
contract MainnetLoan {
    TrialToken public constant USDT = TrialToken(0x55d398326f99059fF775485246999027B3197955);
    TrialToken public ZEC;
    uint256 public constant PRINCIPAL = 0.5 ether;
    uint256 public constant DUE = 0.50075 ether;
    address public lender;
    address public borrower;
    enum State { Empty, Offered, Borrowed, Repaid, Defaulted }
    State public state;
    uint256 public expiry;
    uint256 public pledged;
    bool private busy;
    event Funded(uint256 until);
    event Cancelled();
    event Drawn(uint256 collateral, uint256 dueDate);
    event Closed(bool defaulted);

    constructor(address supplier, address recipient) {
        require(block.chainid == 56 && supplier != address(0) && recipient != address(0) && supplier != recipient);
        ZEC=TrialToken(msg.sender);
        lender=supplier;
        borrower=recipient;
    }
    modifier lock() {
        require(!busy);
        busy=true;
        _;
        busy=false;
    }
    function move(TrialToken token,address from,address to,uint256 amount) private {
        uint256 start=token.balanceOf(to);
        uint256 prior=token.balanceOf(from);
        if(from==address(this)) require(token.transfer(to,amount));
        else require(token.transferFrom(from,to,amount));
        require(token.balanceOf(to)==start+amount && token.balanceOf(from)==prior-amount);
    }
    function fund() external lock {
        require(msg.sender==lender && state==State.Empty && expiry==0);
        require(VaultStatus(address(ZEC)).ready());
        state=State.Offered;
        expiry=block.timestamp+1 days;
        move(USDT,lender,address(this),PRINCIPAL);
        emit Funded(expiry);
    }
    function cancel() external lock {
        require(state==State.Offered && (block.timestamp>expiry || (msg.sender==lender && VaultStatus(address(ZEC)).phase()>=2)));
        state=State.Empty;
        // A closed offer cannot be recycled with the same deposit address.
        move(USDT,address(this),lender,PRINCIPAL);
        emit Cancelled();
    }
    // One transaction locks the collateral and pays the borrower, or neither happens.
    function draw(uint256 amount,uint256 offerExpiry,uint256 deadline) external lock {
        require(msg.sender==borrower && state==State.Offered && expiry==offerExpiry);
        require(block.timestamp<=deadline && block.timestamp<=expiry);
        require(amount==300000 && VaultStatus(address(ZEC)).ready());
        state=State.Borrowed;
        pledged=amount;
        expiry=block.timestamp+7 days;
        move(ZEC,borrower,address(this),amount);
        move(USDT,address(this),borrower,PRINCIPAL);
        emit Drawn(amount,expiry);
    }
    function repay() external lock {
        require(msg.sender==borrower && state==State.Borrowed);
        state=State.Repaid;
        move(USDT,borrower,lender,DUE);
        move(ZEC,address(this),borrower,pledged);
        emit Closed(false);
    }
    function claimDefault() external lock {
        require(msg.sender==lender && state==State.Borrowed && block.timestamp>expiry+2 days);
        state=State.Defaulted;
        move(ZEC,address(this),lender,pledged);
        emit Closed(true);
    }
    function terms() external view returns(address,address,State,uint256,uint256) {
        return (lender,borrower,state,expiry,pledged);
    }
}
