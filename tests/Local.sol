// SPDX-License-Identifier: MIT
pragma solidity ^0.9.0;
// Local test doubles only. Runtime bytecode is installed on an isolated Anvil.
contract Token {
 mapping(address=>uint) public balanceOf;
 mapping(address=>mapping(address=>uint)) public allowance;
 function approve(address spender,uint amount) external returns(bool){
  require(amount!=type(uint).max);allowance[msg.sender][spender]=amount;return true;
 }
 function take(address from,uint amount) external{
  allowance[from][msg.sender]-=amount;
  balanceOf[from]-=amount;
 }
 function credit(address to,uint amount) external{balanceOf[to]+=amount;}
}
contract Mock {
 uint sold;
 function getAmountsOut(uint n,address[] calldata) public view returns(uint[] memory out){
  out=new uint[](2);out[0]=n;out[1]=n*100000 ether/(100000 ether+sold+n);
 }
 function swapExactTokensForTokens(uint n,uint floor,address[] calldata path,address to,uint deadline) external returns(uint[] memory out){
  require(block.timestamp<=deadline);
  out=getAmountsOut(n,path);require(out[1]>=floor);
  Token(path[0]).take(msg.sender,n);
  sold+=n;Token(path[1]).credit(to,out[1]);
 }
}
